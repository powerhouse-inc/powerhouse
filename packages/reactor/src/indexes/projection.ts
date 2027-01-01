import { SelectorWorkerUnavailable } from "document-model/index-selector-host";
import { settleClaims } from "./queue.js";
import { lockIndexSources } from "./writer.js";
import {
  prepareIndexCandidates,
  publishIndexCandidates,
} from "./materialized/index.js";
import type { IndexProviderHost } from "./providers/index.js";
import { canonicalIndexJson } from "document-model";
import {
  projectIndexSource,
  projectModelIndex,
  type IndexContribution,
  type IndexHit,
  type IndexSourceDocument,
  type IndexDependency,
  ModelIndexError,
  IndexQueryError,
} from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import type { DocumentSnapshotRow } from "../read-models/types.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../storage/kysely/document-purges.js";
import type { InstalledIndex } from "./catalog.js";
import { yieldWhenDue } from "../shared/utils.js";
import { rowKey } from "./keys.js";
import {
  certifyIndexSources,
  type CertificationContext,
} from "./certification.js";
import { provenance, sourceVersion, sourceUnseeded } from "./provenance.js";
import type { IndexInput, IndexOutcome } from "./schema.js";

type Snapshot = Pick<
  DocumentSnapshotRow,
  | "scope"
  | "documentType"
  | "branch"
  | "documentId"
  | "content"
  | "metadata"
  | "isDeleted"
>;
interface Entry {
  readonly sortKey: Uint8Array;
  readonly entry: string;
}
interface Receipt {
  readonly outcome: Exclude<IndexOutcome, "pending">;
  readonly cause?: string;
  readonly dependency?: IndexDependency;
  readonly entries?: readonly Entry[];
}

const empty: Receipt = { outcome: "empty" };
const unknown: Receipt = { outcome: "unknown", cause: "PH-DM-INDEX-SOURCE" };

function unknownSource(
  metadata: unknown,
  dependency: IndexDependency,
): Receipt {
  return {
    ...unknown,
    dependency,
    cause:
      provenance(metadata)?.repair === "rebuildView"
        ? "PH-DM-INDEX-REBUILD-VIEW"
        : unknown.cause,
  };
}

export function requiredScopes(dep: IndexDependency) {
  return [
    ...new Set(
      dep.paths.map((path) => (path[0] === "state" ? path[1] : path[0])),
    ),
  ];
}

function failure(error: unknown): string {
  if (error instanceof ModelIndexError) return error.code;
  if (error instanceof IndexQueryError && error.code === "INDEX_LIMIT")
    return "PH-DM-INDEX-LIMIT";
  return "PH-DM-INDEX-INPUT";
}

export class SelectorTemporarilyUnavailable extends IndexQueryError {
  constructor() {
    super("INDEX_UNAVAILABLE");
  }
}

export async function evaluateInput(
  plan: InstalledIndex,
  input: IndexInput,
  rows: readonly Snapshot[],
  signal?: AbortSignal,
): Promise<Receipt> {
  const { handle } = plan;
  const projection = signal ? { ...plan.projection, signal } : plan.projection;
  if (rows.some((row) => row.isDeleted)) return empty;
  const scopes = new Map(rows.map((row) => [row.scope, row]));
  const header = scopes.get("header");
  const document = scopes.get("document");
  const version = sourceVersion(document?.content);
  if (
    !header ||
    !document ||
    version === null ||
    rows.some((row) => row.documentType !== header.documentType)
  )
    return unknown;
  const dependency = handle.dependencies.find(
    (dep) =>
      dep.alias === input.alias &&
      dep.documentType === header.documentType &&
      dep.version === version,
  );
  if (!dependency) return empty;
  const state: Record<string, unknown> = { document: { version } };
  for (const scope of requiredScopes(dependency)) {
    if (scope === "header" || scope === "document") continue;
    const row = scopes.get(scope);
    if (!row) {
      if (sourceUnseeded(document.metadata, scope)) return empty;
      return unknownSource(document.metadata, dependency);
    }
    const proof = provenance(row.metadata);
    if (!proof?.verified || proof.producer !== version)
      return unknownSource(row.metadata, dependency);
    state[scope] = row.content;
  }
  const source: IndexSourceDocument = {
    header: {
      ...(header.content as IndexSourceDocument["header"]),
      id: input.documentId,
      branch: input.branch,
      documentType: header.documentType,
    },
    state: { ...state, document: { version } },
  };
  try {
    const encode = (
      value: IndexHit | IndexContribution,
      sortKey: Uint8Array,
    ): Entry => ({ sortKey, entry: canonicalIndexJson(value) });
    const entries =
      handle.source === "model"
        ? (await projectModelIndex(handle, source, projection)).entries.map(
            (hit) => encode(hit, rowKey(handle, hit)),
          )
        : (
            await projectIndexSource(handle, input.alias, source, projection)
          ).map((row) => encode(row, new Uint8Array()));
    if (entries.length > (projection.limits?.rows ?? 10000))
      throw new IndexQueryError("INDEX_LIMIT");
    return entries.length
      ? { outcome: "published", entries, dependency }
      : empty;
  } catch (error) {
    if (error instanceof SelectorWorkerUnavailable)
      throw new SelectorTemporarilyUnavailable();
    return { outcome: "failed", cause: failure(error), dependency };
  }
}

function snapshots(db: Kysely<Database>) {
  return db
    .selectFrom("DocumentSnapshot")
    .select([
      "scope",
      "documentType",
      "branch",
      "documentId",
      "content",
      "metadata",
      "isDeleted",
    ]);
}

const deferralBudget = 3;
const ageBudgetMs = 5000;
const catchUpBytes = 64 * 1024;

async function catchUpOne(
  trx: Transaction<Database>,
  plan: InstalledIndex,
  batch: readonly IndexInput[],
  locked: readonly IndexInput[],
  scopes: readonly string[],
) {
  const { handle } = plan;
  if (
    handle.source !== "model" ||
    handle.mode !== "document" ||
    "selector" in handle
  )
    return;
  const now = Date.now();
  const contenders = locked.filter(
    (row) =>
      (row.deferrals >= deferralBudget ||
        now - new Date(row.queuedAt).getTime() >= ageBudgetMs) &&
      batch.some(
        (input) =>
          input.id === row.id &&
          input.turn === row.turn &&
          input.revision !== row.revision,
      ),
  );
  if (!contenders.length) return;
  const [target] = contenders.sort(
    (a, b) =>
      b.deferrals - a.deferrals ||
      new Date(a.queuedAt).getTime() - new Date(b.queuedAt).getTime(),
  );
  const rows = await snapshots(trx)
    .where("documentId", "=", target.documentId)
    .where("branch", "=", target.branch)
    .where("scope", "in", scopes)
    .where(
      sql<boolean>`octet_length(content::text) + coalesce(octet_length(metadata::text),0) <= ${Math.floor(catchUpBytes / scopes.length)}`,
    )
    .execute();
  if (rows.length !== scopes.length) return { target };
  const receipt = await evaluateInput(plan, target, rows);
  return {
    target,
    receipt: receipt.outcome === "unknown" ? undefined : receipt,
  };
}

export async function projectBatch(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generation: string,
  current: () => boolean,
  context: CertificationContext,
  providers?: IndexProviderHost,
  checkpoint = yieldWhenDue(),
) {
  const batch = await db
    .selectFrom("IndexInput")
    .selectAll()
    .where("generation", "=", generation)
    .where("outcome", "=", "pending")
    .orderBy("turn")
    .orderBy("id")
    .limit(32)
    .execute();
  if (!batch.length) return 0;
  const scopes = [
    ...new Set([
      "header",
      "document",
      ...plan.handle.dependencies.flatMap(requiredScopes),
    ]),
  ];
  const rows = await snapshots(db)
    .where(
      "documentId",
      "in",
      batch.map((item) => item.documentId),
    )
    .where(
      "branch",
      "in",
      batch.map((item) => item.branch),
    )
    .where("scope", "in", scopes)
    .execute();
  let certified = 0;
  const results = new Map<string, Receipt>();
  for (const input of batch) {
    await checkpoint();
    if (!current()) return 0;
    const observed = rows.filter(
      (row) =>
        row.documentId === input.documentId && row.branch === input.branch,
    );
    if (await certifyIndexSources(db, context, observed, scopes)) certified++;
    results.set(input.id, await evaluateInput(plan, input, observed));
  }
  const materialized = await prepareIndexCandidates(
    plan.handle,
    batch,
    results,
    db,
  );
  return db.transaction().execute(async (trx) => {
    const ids = [
      ...batch.map((input) => input.documentId),
      ...materialized.targetIds,
    ];
    await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(
      trx,
      batch.map((input) => input.documentId),
    );
    const purged = await findPurged(trx, ids);
    const catalog = await trx
      .selectFrom("IndexCatalog")
      .select("status")
      .where("generation", "=", generation)
      .where("binding", "=", plan.binding)
      .where("status", "in", ["building", "active"])
      .forShare()
      .executeTakeFirst();
    if (!catalog || !current()) return 0;
    const locked = await trx
      .selectFrom("IndexInput")
      .selectAll()
      .where("outcome", "=", "pending")
      .where(
        "id",
        "in",
        batch.map((item) => item.id),
      )
      .orderBy("id")
      .forUpdate()
      .execute();
    const retry = await catchUpOne(trx, plan, batch, locked, scopes);
    if (retry?.receipt) results.set(retry.target.id, retry.receipt);
    const claims = retry?.receipt
      ? batch.map((input) =>
          input.id === retry.target.id ? retry.target : input,
        )
      : batch;
    const { accepted, rotated } = await settleClaims(
      trx,
      "IndexInput",
      claims,
      locked,
      retry?.target.id,
    );
    if (!current()) throw new IndexQueryError("INDEX_UNAVAILABLE");
    if (!accepted.length) return certified + rotated;
    await trx
      .deleteFrom("IndexEntry")
      .where(
        "input",
        "in",
        accepted.map((input) => input.id),
      )
      .execute();
    for (const input of accepted) {
      if (purged.has(input.documentId)) {
        await trx.deleteFrom("IndexInput").where("id", "=", input.id).execute();
        continue;
      }
      const receipt = results.get(input.id)!;
      const entries = receipt.entries ?? [];
      for (let offset = 0; offset < entries.length; offset += 200) {
        await trx
          .insertInto("IndexEntry")
          .values(
            entries.slice(offset, offset + 200).map((e, j) => ({
              input: input.id,
              position: offset + j,
              generation,
              branch: input.branch,
              sortKey: e.sortKey,
              entry: e.entry,
            })),
          )
          .execute();
      }
      await trx
        .updateTable("IndexInput")
        .set({
          outcome: receipt.outcome,
          deferrals: 0,
          failure: receipt.cause ?? null,
          version: receipt.dependency?.version ?? null,
          documentType: receipt.dependency?.documentType ?? null,
          queuedAt: sql<Date>`clock_timestamp()`,
        })
        .where("id", "=", input.id)
        .execute();
      await providers?.enqueue(trx, plan, input, entries);
    }
    await publishIndexCandidates(
      trx,
      generation,
      materialized,
      accepted,
      purged,
    );
    if (!current()) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return certified + rotated + accepted.length;
  });
}
