import { IndexQueryError } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import { v4 as uuid } from "uuid";
import type { Database } from "../core/types.js";
import { indexSchema } from "../storage/migrations/index-schema.js";
import type { IndexRetryRequest } from "./admin-types.js";
import type { InstalledIndex } from "./catalog.js";
import type { IndexActionRow } from "./schema.js";

const pageSize = 32;
type Tx = Transaction<Database>;

export async function lockRetryAdmission(trx: Tx, binding: string) {
  await sql`select pg_advisory_xact_lock(1347571018,hashtext(${binding}))`.execute(
    trx,
  );
}

function openScan(db: Kysely<Database>, generation: string) {
  return db
    .selectFrom("IndexAction")
    .where("generation", "=", generation)
    .where("retryThrough", "is not", null);
}

function garbage(db: Kysely<Database>, generation: string) {
  return db
    .selectFrom("IndexRetryTicket")
    .where("generation", "=", generation)
    .where("departed", "is not", null);
}

async function generationActive(
  trx: Tx,
  plan: InstalledIndex,
  generation: string,
) {
  const row = await trx
    .selectFrom("IndexCatalog")
    .select("status")
    .where("binding", "=", plan.binding)
    .where("generation", "=", generation)
    .where("status", "in", ["active", "building"])
    .forShare()
    .executeTakeFirst();
  return !!row;
}

async function enqueue(
  trx: Tx,
  operationId: string,
  generation: string,
  target: { workRef: string } | { tickets: string[] },
) {
  const base = trx
    .updateTable("IndexInput")
    .set({
      outcome: "pending",
      failure: null,
      revision: sql<string>`gen_random_uuid()::text`,
      workRef: sql<string>`gen_random_uuid()::text`,
      turn: sql<string>`default`,
      queuedAt: sql<Date>`clock_timestamp()`,
    })
    .where("generation", "=", generation)
    .where("outcome", "=", "unknown")
    .where(sql<boolean>`failure is distinct from 'PH-DM-INDEX-REBUILD-VIEW'`);
  const claim =
    "workRef" in target
      ? base.where("workRef", "=", target.workRef)
      : base.where(
          "id",
          "in",
          trx
            .selectFrom("IndexRetryTicket")
            .select("input")
            .where("generation", "=", generation)
            .where("ticket", "in", target.tickets),
        );
  const rows = await claim.returning(["id", "revision"]).execute();
  if (rows.length)
    await trx
      .insertInto("IndexActionItem")
      .values(
        rows.map((row) => ({
          operationId,
          input: row.id,
          revision: row.revision,
          outcome: "pending" as const,
        })),
      )
      .execute();
  return rows.length;
}

export async function admitRetry(
  trx: Tx,
  plan: InstalledIndex,
  operationId: string,
  request: IndexRetryRequest,
) {
  const { generation } = request;
  if (!(await generationActive(trx, plan, generation)))
    throw new IndexQueryError("INDEX_PLAN_MISMATCH");
  if (!request.all) {
    if (
      !(await enqueue(trx, operationId, generation, {
        workRef: request.workRef,
      }))
    )
      throw new IndexQueryError("INDEX_INVALID_QUERY");
    return;
  }
  if (await openScan(trx, generation).select("operationId").executeTakeFirst())
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  // Sequence positions alone do not order commits. Save the MVCC cut of
  // this exact last-member lookup to classify concurrent changes on resume.
  const edge = await trx
    .selectFrom("IndexRetryTicket")
    .select(["ticket", sql<string>`pg_current_snapshot()::text`.as("cut")])
    .where("generation", "=", generation)
    .where("departed", "is", null)
    .orderBy("ticket", "desc")
    .limit(1)
    .executeTakeFirst();
  if (!edge) throw new IndexQueryError("INDEX_INVALID_QUERY");
  await trx
    .updateTable("IndexAction")
    .set({ retryCut: edge.cut, retryThrough: edge.ticket })
    .where("operationId", "=", operationId)
    .execute();
}

async function expand(trx: Tx, row: IndexActionRow) {
  if (row.retryCut === null || row.retryThrough === null)
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const { generation, operationId } = row;
  const batch = await trx
    .selectFrom("IndexRetryTicket")
    .select([
      "ticket",
      "input",
      sql<boolean>`pg_visible_in_snapshot(entered,${row.retryCut}::pg_snapshot)
      and (departed is null or not pg_visible_in_snapshot(departed,${row.retryCut}::pg_snapshot))`.as(
        "member",
      ),
    ])
    .where("generation", "=", generation)
    .where("ticket", ">", row.retryAfter)
    .where("ticket", "<=", row.retryThrough)
    .orderBy("ticket")
    .limit(pageSize)
    .execute();
  const members = batch.filter((r) => r.member);
  const ids = members.flatMap((r) => (r.input === null ? [] : [r.input]));
  let changed = 0;
  if (ids.length) {
    const locked = await trx
      .selectFrom("IndexInput")
      .select("id")
      .where("id", "in", ids)
      .orderBy("id")
      .forUpdate()
      .skipLocked()
      .execute();
    if (locked.length !== ids.length) {
      const held = new Set(locked.map((i) => i.id));
      const waiting = await trx
        .selectFrom("IndexRetryTicket")
        .select("ticket")
        .where(
          "ticket",
          "in",
          members.map((r) => r.ticket),
        )
        .where(
          "input",
          "in",
          ids.filter((id) => !held.has(id)),
        )
        .executeTakeFirst();
      if (waiting) return false;
    }
    changed = await enqueue(trx, operationId, generation, {
      tickets: members.map((r) => r.ticket),
    });
  }
  if (changed !== members.length) {
    await trx
      .insertInto("IndexActionItem")
      .values({ operationId, input: uuid(), revision: "", outcome: "failed" })
      .onConflict((c) => c.doNothing())
      .execute();
  }
  const last = batch.at(-1)?.ticket;
  const done = batch.length < pageSize || last === row.retryThrough;
  await trx
    .updateTable("IndexAction")
    .set({
      outcome: "running",
      retryAfter: last ?? row.retryAfter,
      ...(done ? { retryThrough: null, retryCut: null } : {}),
    })
    .where("operationId", "=", operationId)
    .execute();
  return true;
}

async function reclaim(trx: Tx, plan: InstalledIndex, generation: string) {
  await lockRetryAdmission(trx, plan.binding);
  if (await openScan(trx, generation).select("operationId").executeTakeFirst())
    return true;
  const page = garbage(trx, generation)
    .select("ticket")
    .orderBy("ticket")
    .limit(pageSize);
  const result = await trx
    .deleteFrom("IndexRetryTicket")
    .where("ticket", "in", page)
    .executeTakeFirst();
  return Number(result.numDeletedRows) > 0;
}

export async function advanceIndexRetry(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generation: string,
  current: () => boolean,
): Promise<boolean> {
  if (!current()) return false;
  const work = await db
    .selectNoFrom((eb) => [
      eb.exists(openScan(db, generation).select("operationId")).as("scan"),
      eb.exists(garbage(db, generation).select("ticket")).as("cleanup"),
    ])
    .executeTakeFirstOrThrow();
  if (!work.scan && !work.cleanup) return false;
  return db.transaction().execute(async (trx) => {
    if (!current()) return false;
    if (!work.scan) return reclaim(trx, plan, generation);
    if (!(await generationActive(trx, plan, generation))) return false;
    const row = await openScan(trx, generation)
      .selectAll()
      .where("binding", "=", plan.binding)
      .forNoKeyUpdate()
      .skipLocked()
      .executeTakeFirst();
    if (!row) return false;
    if (!(await expand(trx, row))) return false;
    if (!current()) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return true;
  });
}

export async function advanceRetryRetirement(
  trx: Tx,
  generation: string,
): Promise<boolean> {
  const tickets = trx
    .selectFrom("IndexRetryTicket")
    .select("ticket")
    .where("generation", "=", generation)
    .limit(pageSize);
  const removed = await trx
    .deleteFrom("IndexRetryTicket")
    .where("ticket", "in", tickets)
    .executeTakeFirst();
  if (Number(removed.numDeletedRows) >= pageSize) return true;
  const pending = trx
    .selectFrom("IndexAction")
    .select("operationId")
    .where("generation", "=", generation)
    .where("action", "=", "retry")
    .where("outcome", "in", ["accepted", "running"])
    .orderBy("operationId")
    .limit(pageSize);
  const result = await trx
    .updateTable("IndexAction")
    .set({
      outcome: sql<
        "failed" | "completed"
      >`case when "retryThrough" is null and exists (
       select 1 from ${indexSchema(trx)}."IndexActionItem" i where i."operationId"="IndexAction"."operationId" and i.outcome='completed')
       and not exists (select 1 from ${indexSchema(trx)}."IndexActionItem" i
       where i."operationId"="IndexAction"."operationId" and i.outcome <> 'completed')
       then 'completed' else 'failed' end`,
      retryCut: null,
      retryThrough: null,
    })
    .where("operationId", "in", pending)
    .executeTakeFirst();
  return Number(result.numUpdatedRows) >= pageSize;
}
