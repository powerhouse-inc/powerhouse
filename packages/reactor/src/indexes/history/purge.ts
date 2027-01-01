import { isRecord } from "../records.js";
import { canonicalIndexJson } from "document-model";
import { sql, type Insertable, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import { integer, named, unavailable } from "./policy.js";
import type { ExternalFactErasure, IndexHistoryPolicy } from "./types.js";

export async function queueHistoryPurge(
  trx: Transaction<Database>,
  request: Insertable<Database["IndexHistoryPurge"]>,
) {
  await trx
    .insertInto("IndexHistoryPurge")
    .values(request)
    .onConflict((conflict) =>
      conflict
        .columns([
          "tenant",
          "adapter",
          "version",
          "revision",
          "incarnation",
          "documentId",
        ])
        .doUpdateSet({
          reference: sql<string>`gen_random_uuid()::text`,
          requestId: request.requestId,
          attemptedAt: null,
        }),
    )
    .execute();
}

export async function pendingIndexHistoryPurges(
  db: Kysely<Database>,
  tenant: string,
  documentId?: string,
): Promise<number> {
  let query = db.selectFrom("IndexHistoryPurge").where("tenant", "=", tenant);
  if (documentId !== undefined)
    query = query.where("documentId", "=", documentId);
  const row = await query
    .select((eb) => eb.fn.countAll().as("count"))
    .executeTakeFirstOrThrow();
  return Number(row.count);
}

async function eraseCopy(
  db: Kysely<Database>,
  request: ExternalFactErasure,
  policy: IndexHistoryPolicy,
  signal: AbortSignal,
) {
  const active = await db
    .updateTable("IndexHistoryPurge")
    .set({ attemptedAt: sql<Date>`clock_timestamp()` })
    .where("tenant", "=", request.tenant)
    .where("reference", "=", request.reference)
    .returning("reference")
    .executeTakeFirst();
  if (!active) return 0;
  const { tenant } = request;
  const matches = [
    ...(policy.adapters ?? []),
    ...(policy.retiredAdapters ?? []),
  ].filter(
    (adapter) =>
      adapter.name === request.adapter &&
      adapter.version === request.version &&
      adapter.revision === request.revision,
  );
  if (matches.length !== 1) unavailable();
  const acknowledgement: unknown = await matches[0].erase(
    Object.freeze({ ...request }),
    signal,
  );
  if (
    !isRecord(acknowledgement) ||
    acknowledgement.durable !== true ||
    acknowledgement.replayFenced !== true ||
    !named(acknowledgement.receipt) ||
    !isRecord(acknowledgement.request) ||
    canonicalIndexJson(acknowledgement.request) !== canonicalIndexJson(request)
  )
    unavailable();
  signal.throwIfAborted();
  const result = await db
    .deleteFrom("IndexHistoryPurge")
    .where("tenant", "=", tenant)
    .where("adapter", "=", request.adapter)
    .where("version", "=", request.version)
    .where("revision", "=", request.revision)
    .where("incarnation", "=", request.incarnation)
    .where("documentId", "=", request.documentId)
    .where("requestId", "=", request.requestId)
    .where("reference", "=", request.reference)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}

export async function drainIndexHistoryPurges(
  db: Kysely<Database>,
  tenant: string,
  policy: IndexHistoryPolicy,
  signal: AbortSignal,
  limit = 64,
): Promise<number> {
  if (!integer(limit, 1)) unavailable();
  const page = await db
    .selectFrom("IndexHistoryPurge")
    .select([
      "tenant",
      "reference",
      "adapter",
      "revision",
      "version",
      "incarnation",
      "documentId",
      "requestId",
    ])
    .where("tenant", "=", tenant)
    .orderBy(sql`"attemptedAt" asc nulls first`)
    .orderBy("adapter")
    .orderBy("version")
    .orderBy("revision")
    .orderBy("incarnation")
    .orderBy("documentId")
    .limit(limit)
    .execute();
  let erased = 0;
  let blocked = false;
  for (const request of page) {
    signal.throwIfAborted();
    try {
      erased += await eraseCopy(db, request, policy, signal);
    } catch {
      signal.throwIfAborted();
      blocked = true;
    }
  }
  if (blocked) unavailable();
  return erased;
}
