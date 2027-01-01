import { indexDigest, IndexQueryError } from "document-model";
import type { Kysely } from "kysely";
import { auditAdmin } from "./admin-audit.js";
import { admitRetry, lockRetryAdmission } from "./admin-retry.js";
import { v4 as uuid } from "uuid";
import type { Database } from "../core/types.js";
import type {
  IndexAction,
  IndexRetryRequest,
  IndexRebuildRequest,
} from "./admin-types.js";
import type { InstalledIndex } from "./catalog.js";
import { installLockedGeneration, lockIndexRoutes } from "./generations.js";
import type { ModelIndexReadModel } from "./read-model.js";
import type { IndexActionRow } from "./schema.js";

export interface AdminScope {
  readonly store: ModelIndexReadModel;
  readonly plan: InstalledIndex;
  readonly actor: string;
}

function actionRecord(row: IndexActionRow): IndexAction {
  return {
    kind: "powerhouse.index-action",
    formatVersion: 1,
    action: row.action,
    operationId: row.operationId,
    generation: row.generation,
    status: row.outcome,
  };
}

async function outcome(
  db: Kysely<Database>,
  row: IndexActionRow,
): Promise<IndexAction["status"]> {
  if (row.outcome === "completed" || row.outcome === "failed")
    return row.outcome;
  if (row.action === "rebuild") {
    const generation = await db
      .selectFrom("IndexCatalog")
      .select("status")
      .where("generation", "=", row.generation)
      .where("binding", "=", row.binding)
      .executeTakeFirst();
    if (!generation || generation.status === "suspended") return "failed";
    if (generation.status === "building") return "running";
    return "completed";
  }
  const items = db
    .selectFrom("IndexActionItem")
    .select("outcome")
    .where("operationId", "=", row.operationId);
  const state = await db
    .selectNoFrom((eb) => [
      eb.exists(items.where("outcome", "=", "pending")).as("pending"),
      eb.exists(items.where("outcome", "=", "failed")).as("failed"),
      eb.exists(items.where("outcome", "=", "completed")).as("completed"),
      eb
        .exists(
          db
            .selectFrom("IndexCatalog")
            .select("generation")
            .where("generation", "=", row.generation)
            .where("binding", "=", row.binding)
            .where("status", "in", ["building", "active"]),
        )
        .as("active"),
    ])
    .executeTakeFirstOrThrow();
  if (row.retryThrough !== null || state.pending)
    return state.active ? "running" : "failed";
  return state.failed || !state.completed ? "failed" : "completed";
}

async function resolveAction(
  db: Kysely<Database>,
  row: IndexActionRow,
): Promise<IndexAction> {
  const status = await outcome(db, row);
  if (status !== row.outcome) {
    const changed = await db
      .updateTable("IndexAction")
      .set({
        outcome: status,
        ...(status === "failed" && { retryCut: null, retryThrough: null }),
      })
      .where("operationId", "=", row.operationId)
      .where("outcome", "=", row.outcome)
      .where(
        "retryThrough",
        row.retryThrough === null ? "is" : "=",
        row.retryThrough,
      )
      .executeTakeFirst();
    if (!Number(changed.numUpdatedRows)) {
      const fresh = await db
        .selectFrom("IndexAction")
        .selectAll()
        .where("operationId", "=", row.operationId)
        .executeTakeFirstOrThrow();
      return { ...actionRecord(fresh), status: await outcome(db, fresh) };
    }
  }
  return { ...actionRecord(row), status };
}

export async function operationStatus(scope: AdminScope, operationId: string) {
  const { store, plan, actor } = scope;
  const action = await store.database
    .selectFrom("IndexAction")
    .selectAll()
    .where("actor", "=", actor)
    .where("binding", "=", plan.binding)
    .where("operationId", "=", operationId)
    .executeTakeFirst();
  if (!action) throw new IndexQueryError("INDEX_INVALID_QUERY");
  return resolveAction(store.database, action);
}

export async function scheduleAction(
  scope: AdminScope,
  action: IndexAction["action"],
  request: IndexRebuildRequest | IndexRetryRequest,
) {
  const { store, actor, plan } = scope;
  const key = indexDigest(request.requestId);
  const payload = indexDigest(request);
  const result = await store.database.transaction().execute(async (trx) => {
    if (action === "rebuild") await lockIndexRoutes(trx);
    else await lockRetryAdmission(trx, plan.binding);
    const permission =
      action === "retry" && "all" in request && request.all
        ? "retryAll"
        : action;
    const previous = await trx
      .selectFrom("IndexAction")
      .selectAll()
      .where("binding", "=", plan.binding)
      .where("actor", "=", actor)
      .where("action", "=", action)
      .where("request", "=", key)
      .executeTakeFirst();
    if (previous) {
      if (previous.payload !== payload)
        throw new IndexQueryError("INDEX_INVALID_QUERY");
      await auditAdmin(trx, store.policy, actor, permission, "allowed");
      return resolveAction(trx, previous);
    }
    if (!store.current(plan)) throw new IndexQueryError("INDEX_UNAVAILABLE");
    const generation =
      action === "rebuild"
        ? (await installLockedGeneration(trx, plan, request.generation))
            .generation
        : request.generation;
    const row = await trx
      .insertInto("IndexAction")
      .values({
        actor,
        binding: plan.binding,
        action,
        request: key,
        payload,
        generation,
        operationId: uuid(),
        outcome: "accepted",
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    if (action === "retry") {
      if (!("workRef" in request || "all" in request))
        throw new IndexQueryError("INDEX_INVALID_QUERY");
      await admitRetry(trx, plan, row.operationId, request);
    }
    await auditAdmin(trx, store.policy, actor, permission, "allowed");
    if (!store.current(plan)) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return actionRecord(row);
  });
  store.wake();
  return result;
}
