import { indexDigest } from "document-model";
import { sql, type Kysely } from "kysely";
import type { Database } from "../../core/types.js";
import type { JobWriteReadyEvent } from "../../events/types.js";
import { flushIndexStorage } from "../durability.js";
import {
  capturedOccurrences,
  type IndexBarrierOccurrence,
  type IndexBarrierOrigin,
} from "../barrier-evidence.js";
import { getIndexAdmission, unavailable } from "./fence.js";
import type { IndexAdmission, IndexRecoveryCommit } from "./types.js";

const pending = new WeakMap<JobWriteReadyEvent, Kysely<Database>>();

function describe(
  origin: IndexBarrierOrigin,
  writer: string,
  jobId: string,
  occurrences: readonly IndexBarrierOccurrence[],
): IndexRecoveryCommit {
  const [tenant, store, incarnation] = origin;
  const ordinals = Object.freeze(occurrences.map((item) => item.ordinal));
  const digest = indexDigest(occurrences);
  const reference = indexDigest([origin, writer, jobId, ordinals, digest]);
  return Object.freeze({
    tenant,
    store,
    incarnation,
    writer,
    reference,
    jobId,
    ordinals,
    digest,
  });
}

export async function recordRecoveryWrite(
  db: Kysely<Database>,
  trx: Kysely<Database>,
  origin: IndexBarrierOrigin,
  writer: string,
  event: JobWriteReadyEvent,
  occurrences: readonly IndexBarrierOccurrence[],
) {
  if (!occurrences.length) return;
  const { tenant, jobId, reference } = describe(
    origin,
    writer,
    event.jobId,
    occurrences,
  );
  await trx
    .insertInto("IndexRecoveryWrite")
    .values({ tenant, writer, jobId, reference })
    .execute();
  if (getIndexAdmission(db)?.confirmWrite) pending.set(event, db);
}

async function confirm(
  db: Kysely<Database>,
  admission: IndexAdmission,
  event: JobWriteReadyEvent,
  signal: AbortSignal,
) {
  if (!admission.isCurrent() || !admission.confirmWrite) unavailable();
  const { tenant, store, incarnation, writer } = admission;
  const origin = await db
    .selectFrom("IndexBarrierOrigin")
    .select("logIncarnation")
    .where("tenant", "=", tenant)
    .where("store", "=", store)
    .where("incarnation", "=", incarnation)
    .executeTakeFirstOrThrow();
  const source: IndexBarrierOrigin = [
    tenant,
    store,
    incarnation,
    origin.logIncarnation,
  ];
  const operations = await capturedOccurrences(db, source, event.operations);
  const commit = describe(source, writer, event.jobId, operations);
  const waiting = db
    .selectFrom("IndexRecoveryWrite")
    .select("reference")
    .where("tenant", "=", tenant)
    .where("writer", "=", writer)
    .where("jobId", "=", event.jobId);
  if ((await waiting.executeTakeFirst())?.reference !== commit.reference)
    unavailable();
  const through = await admission.confirmWrite(commit, signal);
  await db.transaction().execute(async (trx) => {
    signal.throwIfAborted();
    const updated = await trx
      .updateTable("IndexRecovery")
      .set({ through: sql<number>`greatest(through, ${through}::bigint)` })
      .where("tenant", "=", tenant)
      .where("writer", "=", writer)
      .where("incarnation", "=", incarnation)
      .where("state", "=", "active")
      .executeTakeFirst();
    if (Number(updated.numUpdatedRows) !== 1) unavailable();
    const removed = await trx
      .deleteFrom("IndexRecoveryWrite")
      .where("reference", "=", commit.reference)
      .where("writer", "=", writer)
      .executeTakeFirst();
    if (Number(removed.numDeletedRows) !== 1) unavailable();
    await trx
      .updateTable("IndexBarrier")
      .set({ confirmed: true })
      .where("tenant", "=", tenant)
      .where("jobId", "=", event.jobId)
      .where("confirmed", "=", false)
      .execute();
    signal.throwIfAborted();
    if (!admission.isCurrent()) unavailable();
  });
  await flushIndexStorage(db);
}

export function localRecoveryDatabase(event: JobWriteReadyEvent) {
  return pending.get(event);
}

export function unconfirmedWrite(db: Kysely<Database>): Error {
  getIndexAdmission(db)?.quarantine();
  const error = new Error(
    "The write may have committed. Recovery must confirm it before another submission.",
  );
  error.name = "IndexWriteUnconfirmedError";
  return error;
}

export async function confirmRecoveryWrite(
  db: Kysely<Database>,
  event: JobWriteReadyEvent,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<boolean> {
  const admission = getIndexAdmission(db);
  if (!admission?.confirmWrite || !admission.isCurrent()) return false;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const expired = new Promise<false>((resolve) => {
    controller.signal.addEventListener("abort", () => resolve(false), {
      once: true,
    });
  });
  const timer = setTimeout(abort, Math.max(1, timeoutMs));
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  try {
    const accepted = await Promise.race([
      expired,
      event.operations.length
        ? confirm(db, admission, event, controller.signal).then(
            () => true,
            () => false,
          )
        : db
            .selectFrom("IndexRecoveryWrite")
            .select("reference")
            .where("tenant", "=", admission.tenant)
            .where("writer", "=", admission.writer)
            .where("jobId", "=", event.jobId)
            .executeTakeFirst()
            .then(
              (row) => !row,
              () => false,
            ),
    ]);
    if (!accepted || !admission.isCurrent()) {
      admission.quarantine();
      return false;
    }
    pending.delete(event);
    return true;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
