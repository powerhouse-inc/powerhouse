import { IndexCursorStore, indexRetentionBytes } from "./cursor-store.js";
import {
  defaultIndexLimits,
  hasIndexCandidates,
  indexDigest,
  IndexQueryError,
} from "document-model";
import { sql, type Transaction } from "kysely";
import { v4 as uuid } from "uuid";
import type { Database } from "../core/types.js";
import { pendingCandidateScan } from "./materialized/feeds.js";
import type { AdminScope } from "./admin-actions.js";
import type {
  IndexFailureStatus,
  IndexGenerationStatus,
  IndexStatus,
} from "./admin-types.js";
import type { ModelIndexReadModel } from "./read-model.js";
import type { IndexGeneration } from "./schema.js";

const maxGenerations = 8;
const maxFailures = 25;
interface StatusCursor {
  actor: string;
  binding: string;
  generation: string;
  after?: string;
  expires: number;
}
const cursors = new WeakMap<
  ModelIndexReadModel,
  IndexCursorStore<StatusCursor>
>();

function more(
  scope: AdminScope,
  generation: string,
  after?: string,
  replace?: string,
) {
  const { store, plan, actor } = scope;
  const key = uuid();
  const vault = cursors.get(store) ?? new IndexCursorStore<StatusCursor>();
  const entry = {
    actor,
    binding: plan.binding,
    generation,
    after,
    expires: Date.now() + defaultIndexLimits.snapshotLifetimeMs,
  };
  vault.set(key, entry, {
    reader: indexDigest([actor, plan.binding]),
    limits: defaultIndexLimits,
    bytes: indexRetentionBytes(entry),
    replace,
  });
  cursors.set(store, vault);
  return key;
}

function resume({ store, plan, actor }: AdminScope, cursor: string) {
  const item = cursors.get(store)?.get(cursor);
  if (
    !item ||
    item.actor !== actor ||
    item.binding !== plan.binding ||
    item.expires <= Date.now()
  ) {
    throw new IndexQueryError("INDEX_CURSOR_STALE");
  }
  return item;
}

function safeFailure(item: {
  failure: string | null;
  outcome: string;
  workRef: string;
}): IndexFailureStatus {
  if (item.outcome === "unknown" && item.failure === "PH-DM-INDEX-REBUILD-VIEW")
    return { code: "PH-DM-INDEX-SOURCE", nextAction: "rebuildView" };
  if (item.outcome === "unknown")
    return {
      code: "PH-DM-INDEX-SOURCE",
      nextAction: "retryWork",
      workRef: item.workRef,
    };
  const code =
    item.failure && /^PH-DM-INDEX-[A-Z-]{1,32}$/u.test(item.failure)
      ? item.failure
      : "PH-DM-INDEX-INPUT";
  return {
    code,
    nextAction: ["PH-DM-INDEX-INPUT", "PH-DM-INDEX-IDENTITY"].includes(code)
      ? "correctInput"
      : "reviewPlan",
  };
}

async function candidateStatus(trx: Transaction<Database>, generation: string) {
  const scan = await pendingCandidateScan(trx, generation);
  const feeds = trx
    .selectFrom("IndexCandidateInput as input")
    .where("input.generation", "=", generation)
    .where("input.source", "is", null);
  const work = feeds
    .select("input.queuedAt")
    .where("input.pending", "=", true)
    .unionAll(
      trx
        .selectFrom("IndexCandidateInvalidation")
        .select("queuedAt")
        .where("generation", "=", generation),
    );
  const stats = await trx
    .selectFrom(work.as("work"))
    .select((eb) => [
      eb.fn.countAll().as("pending"),
      eb.fn.min("queuedAt").as("oldest"),
    ])
    .executeTakeFirstOrThrow();
  const settled = await feeds
    .leftJoin("IndexCandidateFence as fence", "input.id", "fence.input")
    .where("input.pending", "=", false)
    .select((eb) => [
      eb.fn.count("fence.input").as("errors"),
      eb.fn
        .min("input.queuedAt")
        .filterWhere("fence.input", "is not", null)
        .as("failedAt"),
      eb.fn
        .max("input.queuedAt")
        .filterWhere("fence.input", "is", null)
        .as("last"),
    ])
    .executeTakeFirstOrThrow();
  return { ...stats, ...settled, scan };
}

function instant(value: Date | null | undefined, fallback: number) {
  return value ? new Date(value).getTime() : fallback;
}

async function generationStatus(
  trx: Transaction<Database>,
  scope: AdminScope,
  row: IndexGeneration,
  after?: string,
) {
  const { store, plan } = scope;
  const { generation, status, scanAfter } = row;
  const base = trx
    .selectFrom("IndexInput")
    .where("generation", "=", generation);
  const stats = await base
    .select([
      sql<number>`count(*) filter (where outcome='pending')`.as("pending"),
      sql<number>`count(*) filter (where outcome in ('failed','unknown'))`.as(
        "errors",
      ),
      sql<Date | null>`min("queuedAt") filter (where outcome='pending')`.as(
        "oldest",
      ),
      sql<Date | null>`max("queuedAt") filter (where outcome in ('published','empty'))`.as(
        "last",
      ),
    ])
    .executeTakeFirstOrThrow();
  const examples = await base
    .select(["id", "failure", "workRef", "outcome", "queuedAt"])
    .where("outcome", "in", ["unknown", "failed"])
    .$if(!!after, (q) => q.where("id", ">", after!))
    .orderBy("id")
    .limit(maxFailures + 1)
    .execute();
  const provider = await trx
    .selectFrom("IndexProviderOutbox")
    .select([
      sql<number>`count(*) filter (where status='pending')`.as("transfer"),
      sql<number>`count(*) filter (where status='deleting')`.as("purge"),
    ])
    .where("generation", "=", generation)
    .executeTakeFirstOrThrow();
  const differences = await trx
    .selectFrom("IndexComparison")
    .select([
      sql<number>`count(*)`.as("debt"),
      sql<number>`count(*) filter(where status='different')`.as(
        "disagreements",
      ),
    ])
    .where("generation", "=", generation)
    .executeTakeFirstOrThrow();
  const { extensions } = await trx
    .selectFrom("IndexExtensionChange")
    .select((eb) => eb.fn.countAll().as("extensions"))
    .where("generation", "=", generation)
    .executeTakeFirstOrThrow();
  const candidate = hasIndexCandidates(plan.handle)
    ? await candidateStatus(trx, generation)
    : undefined;
  const now = Date.now();
  const failures: IndexFailureStatus[] = [];
  if (candidate?.failedAt && !after) {
    failures.push({
      code: "PH-DM-INDEX-SOURCE",
      ageMs: Math.max(0, now - new Date(candidate.failedAt).getTime()),
      nextAction: "restoreDependency",
    });
  }
  const capacity = maxFailures - failures.length;
  for (const example of examples.slice(0, capacity)) {
    failures.push({
      ...safeFailure(example),
      ageMs: Math.max(0, now - new Date(example.queuedAt).getTime()),
    });
  }
  const blockedBy: IndexFailureStatus[] = [];
  if (plan.blocked || status === "suspended" || !store.current(plan)) {
    blockedBy.push({
      code:
        plan.blocked === "SELECTOR"
          ? "PH-DM-INDEX-SELECTOR"
          : plan.blocked === "REVISION"
            ? "PH-DM-INDEX-REVISION"
            : "INDEX_UNAVAILABLE",
      nextAction: "restoreDependency",
    });
  }
  if (Number(differences.disagreements))
    blockedBy.push({
      code: "PH-DM-INDEX-DISAGREEMENT",
      nextAction: "reviewPlan",
    });
  const inactive = status === "retired" || !!blockedBy.length;
  const pending = Number(stats.pending) + Number(candidate?.pending ?? 0);
  const oldest = Math.min(
    instant(stats.oldest, Infinity),
    instant(candidate?.oldest, Infinity),
  );
  const last = Math.max(
    instant(stats.last, -Infinity),
    instant(candidate?.last, -Infinity),
  );
  const comparison = Number(differences.debt) + Number(extensions);
  const scanning =
    scanAfter !== "" ||
    !!candidate?.scan ||
    (status === "building" &&
      (row.creationAfter !== -1 ||
        (row.replaces !== null &&
          (row.predecessorAfter !== "" || row.feedsAfter !== ""))));
  const partial = !!(
    pending ||
    comparison ||
    Number(stats.errors) ||
    Number(candidate?.errors ?? 0)
  );
  const info: IndexGenerationStatus = {
    generation,
    phase: status,
    serving: status === "active" && !inactive,
    coverage: inactive
      ? "unavailable"
      : scanning
        ? "scanning"
        : partial
          ? "partial"
          : "complete",
    scanPosition: scanning
      ? indexDigest([
          generation,
          scanAfter,
          row.creationAfter,
          row.predecessorAfter,
          row.feedsAfter,
          candidate?.scan ?? null,
        ])
      : null,
    pending,
    oldestPendingMs: Number.isFinite(oldest)
      ? Math.max(0, Date.now() - oldest)
      : null,
    lastSuccess: Number.isFinite(last) ? new Date(last).toISOString() : null,
    failures,
    blockedBy,
    nextAction:
      blockedBy[0]?.nextAction ??
      (inactive
        ? "none"
        : (failures[0]?.nextAction ??
          (scanning || partial || status === "building" ? "wait" : "none"))),
    obligations: {
      comparison,
      transfer: Number(provider.transfer),
      restore: blockedBy.length,
      purge: Number(provider.purge),
    },
  };
  return {
    info: inactive ? withoutRetry(info) : info,
    after: examples.length > capacity ? examples[capacity - 1].id : undefined,
  };
}

export function withoutRetry(
  status: IndexGenerationStatus,
): IndexGenerationStatus {
  return {
    ...status,
    nextAction: status.nextAction === "retryWork" ? "none" : status.nextAction,
    failures: status.failures.map(({ workRef: _, ...item }) =>
      item.nextAction === "retryWork" ? { ...item, nextAction: "none" } : item,
    ),
  };
}

export async function indexStatus(
  scope: AdminScope,
  cursor?: string,
): Promise<IndexStatus> {
  const { store, plan } = scope;
  const position = cursor ? resume(scope, cursor) : undefined;
  return store.database
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const rows = await trx
        .selectFrom("IndexCatalog")
        .selectAll()
        .where("binding", "=", plan.binding)
        .$if(!!position, (q) =>
          q.where("generation", ">=", position!.generation),
        )
        .orderBy("generation")
        .limit(maxGenerations + 1)
        .execute();
      const generations: IndexGenerationStatus[] = [];
      let next: { generation: string; after?: string } | undefined;
      for (const row of rows) {
        if (generations.length === maxGenerations) {
          next = { generation: row.generation };
          break;
        }
        const detail = await generationStatus(
          trx,
          scope,
          row,
          row.generation === position?.generation ? position.after : undefined,
        );
        generations.push(detail.info);
        if (detail.after) {
          next = { generation: row.generation, after: detail.after };
          break;
        }
      }
      const withdrawal = plan.authority
        ? await trx
            .selectFrom("IndexWithdrawal")
            .select(["recordedAt", "completedAt"])
            .where("authority", "=", plan.authority)
            .executeTakeFirst()
        : undefined;
      const storageWithdrawal = !withdrawal
        ? undefined
        : withdrawal.completedAt
          ? "completed"
          : withdrawal.recordedAt
            ? "draining"
            : "recording";
      const nextCursor = next
        ? more(scope, next.generation, next.after, cursor)
        : undefined;
      if (!next && cursor) cursors.get(store)?.consume(cursor);
      return {
        kind: "powerhouse.index-status",
        formatVersion: 1,
        planDigest: plan.handle.planDigest,
        ...(plan.blocked === "REVISION" && {
          blockedBy: [
            {
              code: "PH-DM-INDEX-REVISION",
              nextAction: "restoreDependency" as const,
            },
          ],
        }),
        generations,
        ...(storageWithdrawal && { storageWithdrawal }),
        ...(nextCursor && { nextCursor }),
      };
    });
}
