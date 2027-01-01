import {
  isBaseReducerVersion,
  type ProtocolVersions,
} from "@powerhousedao/shared/document-model";
import { canonicalIndexJson } from "document-model";
import { sql, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import { yieldToMain } from "../shared/utils.js";
import { replayDomain, type ReplayWindow } from "./certification-domain.js";
import type {
  CertificationContext,
  CertificationSnapshot,
  MetadataUpdate,
} from "./certification.js";
import {
  creationMetadata,
  domainScopes,
  provenance,
  sourceUnseeded,
  sourceVersion,
  withProvenance,
} from "./provenance.js";

const maxPageRows = 128;
const targetPageBytes = 1024 * 1024;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function position(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function supportedProtocol(value: unknown): value is ProtocolVersions {
  return (
    record(value) &&
    Object.values(value).every(position) &&
    isBaseReducerVersion(value["base-reducer"])
  );
}

async function replayWindow(
  trx: Transaction<Database>,
  { documentId, branch }: CertificationSnapshot,
  scopes: readonly string[],
): Promise<ReplayWindow | undefined> {
  const row = await trx
    .selectFrom("Operation")
    .where("documentId", "=", documentId)
    .where("branch", "=", branch)
    .where("scope", "in", scopes)
    .select([
      sql<number>`count(*)`.as("count"),
      sql<number>`max(octet_length(action::text))`.as("largest"),
      sql<number>`sum(octet_length(action::text))`.as("bytes"),
    ])
    .executeTakeFirstOrThrow();
  const count = Number(row.count);
  if (!position(count) || !count) return;
  const limit = Math.max(
    1,
    Math.min(
      maxPageRows,
      Math.floor(targetPageBytes / Number(row.largest)) - 1,
    ),
  );
  return { count, limit, bytes: Number(row.bytes) };
}

function page(
  trx: Transaction<Database>,
  { documentId, branch }: CertificationSnapshot,
  scopes: readonly string[],
  after: number,
  limit: number,
) {
  const log = trx
    .selectFrom("operation_index_operations")
    .selectAll()
    .where("documentId", "=", documentId)
    .where("branch", "=", branch)
    .where("scope", "in", scopes)
    .where("ordinal", ">", after)
    .orderBy("ordinal")
    .limit(limit)
    .as("log");
  return trx
    .selectFrom(log)
    .leftJoin("Operation as stored", (join) =>
      join
        .onRef("stored.opId", "=", "log.opId")
        .onRef("stored.index", "=", "log.index")
        .onRef("stored.skip", "=", "log.skip"),
    )
    .select([
      "log.scope",
      "log.skip",
      "log.index",
      "log.ordinal",
      "log.hash",
      "log.documentType",
      "stored.action",
      "stored.error",
      "stored.deniedReason",
      sql<boolean>`"stored"."documentId" = "log"."documentId" and "stored"."documentType" = "log"."documentType"
        and "stored".branch = "log".branch and "stored".scope = "log".scope
        and "stored".action = "log".action and "stored".hash = "log".hash
        and "stored"."deniedReason" is not distinct from "log"."deniedReason"
        and "stored"."timestampUtcMs" = "log"."timestampUtcMs"::timestamptz`.as(
        "agreed",
      ),
    ])
    .orderBy("log.ordinal")
    .execute();
}

type Event = Awaited<ReturnType<typeof page>>[number];

async function* history(
  trx: Transaction<Database>,
  document: CertificationSnapshot,
  scopes: readonly string[],
  limit: number,
) {
  let after = -1;
  for (;;) {
    const rows = await page(trx, document, scopes, after, limit);
    for (const row of rows) {
      yield row;
      after = Number(row.ordinal);
    }
    if (rows.length < limit) return;
    await yieldToMain();
  }
}

function matches(
  row: CertificationSnapshot,
  event: Event | undefined,
): boolean {
  return (
    !!event &&
    Number(row.lastOperationOrdinal) === Number(event.ordinal) &&
    row.lastOperationIndex === event.index &&
    row.lastOperationHash === event.hash
  );
}

async function verifyHistory(
  { registry, gate }: CertificationContext,
  header: CertificationSnapshot,
  document: CertificationSnapshot,
  rows: AsyncIterable<Event>,
  window: ReplayWindow,
  domains: readonly string[],
  version: number,
) {
  const { documentId, documentType } = document;
  const known = new Set(registry.getSupportedVersions(documentType));
  const counts = new Map<string, number>();
  const heads = new Map<string, Event>();
  const seeded = new Set<string>();
  let effective: number | undefined;
  let hasCreation = false;
  const rewrites = new Set<string>();
  let seen = 0;
  for await (const row of rows) {
    const { action, scope, index } = row;
    if (
      !row.agreed ||
      ++seen > window.count ||
      !position(row.skip) ||
      row.documentType !== documentType ||
      !record(action) ||
      action.scope !== scope ||
      typeof action.type !== "string" ||
      !position(Number(row.ordinal)) ||
      Number(row.ordinal) > Number(header.lastOperationOrdinal) ||
      index !== (counts.get(scope) ?? 0)
    )
      return;
    if (
      row.skip > 0 ||
      action.type === "RETRACT" ||
      action.type === "UNDO" ||
      action.type === "REDO"
    )
      rewrites.add(scope);
    counts.set(scope, index + 1);
    heads.set(scope, row);
    if (row.deniedReason != null || row.error != null) continue;
    const { type, input } = action;
    if (scope !== "document") {
      if (!hasCreation) return;
      if (type !== "NOOP" && type !== "RETRACT") seeded.add(scope);
      continue;
    }
    if (
      !record(input) ||
      input.documentId !== documentId ||
      input.model !== documentType
    )
      return;
    if (type === "CREATE_DOCUMENT") {
      if (
        index !== 0 ||
        hasCreation ||
        !supportedProtocol(input.protocolVersions) ||
        gate.refusalOf(input.protocolVersions, documentType) ||
        !record(header.content) ||
        canonicalIndexJson(header.content.protocolVersions) !==
          canonicalIndexJson(input.protocolVersions)
      )
        return;
      hasCreation = true;
      continue;
    }
    if (type !== "UPGRADE_DOCUMENT" || !hasCreation) return;
    const { fromVersion, toVersion, revision } = input;
    if (
      !position(fromVersion) ||
      !position(toVersion) ||
      !known.has(toVersion || 1)
    )
      return;
    if (fromVersion === 0) {
      if (effective !== undefined || seeded.size) return;
      const state = input.initialState ?? input.state;
      if (state !== undefined && !record(state)) return;
      for (const name of domains) {
        if (record(state?.[name])) {
          seeded.add(name);
          heads.set(name, row);
        }
      }
    } else {
      if (
        fromVersion !== effective ||
        toVersion <= fromVersion ||
        !record(revision) ||
        revision.document !== index ||
        domains.some(
          (name) => (revision[name] ?? 0) !== (counts.get(name) ?? 0),
        )
      )
        return;
      const path = registry.computeUpgradePath(
        documentType,
        fromVersion,
        toVersion,
      );
      if (
        path.length !== toVersion - fromVersion ||
        path.some(
          (transition, i) => transition.toVersion !== fromVersion + i + 1,
        )
      )
        return;
      for (const name of domains) {
        if (!seeded.has(name)) return;
        heads.set(name, row);
      }
    }
    effective = toVersion || 1;
  }
  if (
    seen !== window.count ||
    !hasCreation ||
    version !== (effective ?? 1) ||
    !known.has(version) ||
    !matches(document, heads.get("document")) ||
    !record(header.content)
  )
    return;
  const revision = header.content.revision;
  if (record(revision)) {
    for (const scope of ["document", ...domains]) {
      const count = revision[scope] ?? 0;
      if (!position(count) || count > (counts.get(scope) ?? 0)) return;
    }
  }
  return { seeded, heads, rewrites };
}

export async function replaySources(
  trx: Transaction<Database>,
  context: CertificationContext,
  captured: readonly CertificationSnapshot[],
  domains: readonly string[],
  version: number,
): Promise<MetadataUpdate[]> {
  const document = captured.find((row) => row.scope === "document");
  const header = captured.find((row) => row.scope === "header");
  if (!document || !header || sourceVersion(document.content) !== version)
    return [];
  const scopes = ["document", ...domains];
  const window = await replayWindow(trx, document, scopes);
  if (!window) return [];
  let proof: Awaited<ReturnType<typeof verifyHistory>>;
  try {
    proof = await verifyHistory(
      context,
      header,
      document,
      history(trx, document, scopes, window.limit),
      window,
      domains,
      version,
    );
  } catch {
    return [];
  }
  if (!proof) return [];
  const updates: MetadataUpdate[] = [];
  const unseeded: string[] = domainScopes.filter(
    (scope) =>
      !domains.includes(scope) && sourceUnseeded(document.metadata, scope),
  );
  let missing = false;
  for (const scope of domains) {
    const row = captured.find((item) => item.scope === scope);
    if (!proof.seeded.has(scope)) {
      if (!row) unseeded.push(scope);
      continue;
    }
    if (!row) {
      missing = true;
      continue;
    }
    if (!matches(row, proof.heads.get(scope))) continue;
    const derived = await replayDomain(
      trx,
      context,
      row,
      window,
      proof.rewrites.has(scope),
    );
    if (
      !derived ||
      sourceVersion(derived.state.document) !== version ||
      derived.state.document.isDeleted
    )
      continue;
    const state = (derived.state as Record<string, unknown>)[scope];
    if (!record(state)) continue;
    const agrees =
      canonicalIndexJson(state) === canonicalIndexJson(row.content);
    const metadata = withProvenance(row.metadata, {
      executed: version,
      producer: agrees ? version : (provenance(row.metadata)?.producer ?? null),
      verified: agrees,
      ...(!agrees && { repair: "rebuildView" }),
    });
    updates.push({ row, metadata });
  }
  const creation = creationMetadata(document.metadata, version, true, unseeded);
  updates.push({
    row: document,
    metadata: missing
      ? withProvenance(document.metadata, {
          ...creation.indexSource,
          repair: "rebuildView",
        })
      : creation,
  });
  return updates;
}
