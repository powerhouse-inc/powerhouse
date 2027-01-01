import {
  appendWithoutApplying,
  derivesByRule,
  isDenied,
  withProtocolVersions,
  type Operation,
  type PHDocument,
} from "@powerhousedao/shared/document-model";
import type { Kysely, Transaction } from "kysely";
import { KyselyWriteCache } from "../cache/kysely-write-cache.js";
import type { Database } from "../core/types.js";
import { yieldToMain } from "../shared/utils.js";
import {
  applyRowsByRule,
  applyTailPendingUpgrades,
  extractModuleVersion,
  readDocumentScope,
  scopeVersions,
} from "../derivation/index.js";
import { KyselyOperationStore } from "../storage/kysely/store.js";
import type { Database as StorageDatabase } from "../storage/kysely/types.js";
import { passthroughKeyframeStore } from "../storage/passthrough-keyframe-store.js";
import type {
  CertificationContext,
  CertificationSnapshot,
} from "./certification.js";
import { omittedPositions } from "./certification-positions.js";

export interface ReplayWindow {
  readonly count: number;
  readonly bytes: number;
  readonly limit: number;
}

class CertificationStore extends KyselyOperationStore {
  constructor(
    trx: Transaction<Database>,
    private readonly limit: number,
  ) {
    super(trx as unknown as Kysely<StorageDatabase>);
  }
  async *pages(
    documentId: string,
    scope: string,
    branch: string,
    revision = -1,
  ) {
    for (;;) {
      const page = await super.getSince(
        documentId,
        scope,
        branch,
        revision,
        undefined,
        { cursor: "0", limit: this.limit },
      );
      yield page.results;
      if (!page.nextCursor) return;
      await yieldToMain();
      revision = page.results[page.results.length - 1].index;
    }
  }
  override async getSince(
    ...args: Parameters<KyselyOperationStore["getSince"]>
  ) {
    const [documentId, scope, branch, revision, filter, paging] = args;
    if (scope !== "document" || filter || paging)
      return super.getSince(...args);
    const results: Operation[] = [];
    for await (const page of this.pages(documentId, scope, branch, revision)) {
      for (const row of page)
        if (!row.error && !isDenied(row)) results.push(row);
    }
    return { results, options: { cursor: "0", limit: results.length } };
  }
}

async function stream(
  trx: Transaction<Database>,
  store: CertificationStore,
  { registry, gate }: CertificationContext,
  row: CertificationSnapshot,
  rewrites: boolean,
): Promise<PHDocument | undefined> {
  const { documentId, branch, scope } = row;
  const read = await readDocumentScope(
    store,
    registry,
    gate,
    documentId,
    branch,
    undefined,
  );
  const { pendingUpgrades, validatedUpgrades } = read;
  let document = read.document;
  const version =
    validatedUpgrades.at(-1)?.toVersion ?? extractModuleVersion(document);
  const versions = scopeVersions(
    registry,
    document.header,
    scope,
    validatedUpgrades,
    pendingUpgrades,
    version,
  );
  const caps = gate.headerCapabilities(document.header);
  const rule = derivesByRule(caps, scope);
  if (rewrites && !rule && validatedUpgrades.length) return;
  const omitted = rewrites
    ? await omittedPositions(trx, row, caps.undo)
    : undefined;
  if (rewrites && !omitted) return;
  if (rule) {
    document = {
      ...document,
      state: {
        ...document.state,
        [scope]: (document.initialState as Record<string, unknown>)[scope],
      },
    };
  }
  for await (const page of store.pages(documentId, scope, branch)) {
    if (!page.length) break;
    const ignore = await omitted?.(page[0].index, page[page.length - 1].index);
    if (rule) {
      document = applyRowsByRule(
        document,
        page,
        (op) =>
          !isDenied(op) &&
          op.action.type !== "RETRACT" &&
          !ignore?.has(op.index),
        versions,
      );
      continue;
    }
    for (const operation of page) {
      const v = versions.versionOf(operation);
      document = versions.upgradeTo(document, v);
      if (isDenied(operation) || ignore?.has(operation.index)) {
        document = appendWithoutApplying(document, operation, scope);
      } else {
        const mod = registry.getModule(read.documentType, v);
        document = withProtocolVersions(
          mod.reducer(document, operation.action, undefined, {
            skip: operation.skip,
            ignoreSkipOperations: Boolean(omitted),
            protocolVersion: gate.headerCapabilities(document.header).version,
            replayOptions: { operation },
            skipIndexValidation: true,
          }),
          document.header.protocolVersions,
        );
      }
      document = {
        ...document,
        operations: { ...document.operations, [scope]: [operation] },
        clipboard: [],
      };
    }
  }
  return applyTailPendingUpgrades(document, pendingUpgrades, scope, undefined);
}

export async function replayDomain(
  trx: Transaction<Database>,
  context: CertificationContext,
  row: CertificationSnapshot,
  window: ReplayWindow,
  rewrites: boolean,
): Promise<PHDocument | undefined> {
  try {
    const store = new CertificationStore(trx, window.limit);
    if (!rewrites || window.count > window.limit) {
      const derived = await stream(trx, store, context, row, rewrites);
      if (
        derived ||
        !rewrites ||
        window.count > 2048 ||
        window.bytes > 8 * 1024 * 1024
      )
        return derived;
    }
    const cache = new KyselyWriteCache(
      passthroughKeyframeStore,
      store,
      context.registry,
      {
        gate: context.gate,
        maxDocuments: 1,
        ringBufferSize: 1,
        keyframeInterval: Number.MAX_SAFE_INTEGER,
      },
    );
    return await cache.getState(row.documentId, row.scope, row.branch);
  } catch {
    return;
  }
}
