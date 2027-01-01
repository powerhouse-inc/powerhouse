import { getLocalWorker } from "../../core/local-worker.js";
import { flushIndexStorage } from "../durability.js";
import {
  claimLocalPartition,
  type LocalIndexHost,
  type LocalIndexLease,
} from "../local.js";
import { IndexQueryError } from "document-model";
import {
  sql,
  type Kysely,
  type QueryExecutorProvider,
  type Transaction,
} from "kysely";
import type { Database } from "../../core/types.js";
import { rebaseIndexTransactions } from "./transaction-clock.js";
import { indexSchema } from "../../storage/migrations/index-schema.js";
import type {
  IndexAdmission,
  IndexRecoveryDatabase,
  IndexRecoveryRequest,
} from "./types.js";

type RecoveryRow = IndexRecoveryDatabase["IndexRecovery"];
const admissions = new WeakMap<object, IndexAdmission>();

export function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export function getIndexAdmission(
  database: object,
): IndexAdmission | undefined {
  return admissions.get(database);
}

export function localWriter(db: object) {
  return admissions.get(db)?.local ?? getLocalWorker(db);
}

export function isIndexStoreCurrent(database: object): boolean {
  const writer = getLocalWorker(database);
  if (writer) return Atomics.load(writer.stopped, 0) === 0;
  return admissions.get(database)?.isCurrent() ?? true;
}

/** Keep the epoch pinned until a writer commits, or confirm it at the end of a read. */
export async function guardLocalEpoch(
  database: object,
  connection: QueryExecutorProvider & Parameters<typeof indexSchema>[0],
) {
  const lease = localWriter(database);
  if (!lease) return;
  if (!isIndexStoreCurrent(database)) unavailable();
  const schema = indexSchema(connection);
  const { rows } = await sql`select 1 from ${schema}."IndexLocalPartition"
    where epoch=${lease.epoch} and owner=${lease.owner} and not retired for share`.execute(
    connection,
  );
  if (!rows.length || !isIndexStoreCurrent(database)) unavailable();
}

export function attach(database: object, admission: IndexAdmission) {
  admissions.set(database, admission);
}

export async function assertWriter(
  db: Kysely<Database>,
  tenant: string,
  writer: string | undefined,
) {
  const current = await db
    .selectFrom("IndexRecovery")
    .select(["tenant", "writer", "state"])
    .$if(db.isTransaction, (qb) => qb.forShare())
    .executeTakeFirst();
  if (
    current
      ? current.tenant !== tenant ||
        current.state !== "active" ||
        current.writer !== writer
      : writer
  )
    unavailable();
}

async function lock(trx: Transaction<Database>) {
  const schema = indexSchema(trx);
  await sql`lock table ${schema}."IndexRecovery" in share row exclusive mode`.execute(
    trx,
  );
  return trx.selectFrom("IndexRecovery").selectAll().executeTakeFirst();
}

async function suspend(
  trx: Transaction<Database>,
  tenant: string,
  keepCopies: boolean,
) {
  const schema = indexSchema(trx);
  await sql`lock table ${schema}."DocumentSnapshot" in share mode`.execute(trx);
  await sql`lock table ${schema}."IndexCatalog" in share row exclusive mode`.execute(
    trx,
  );
  await sql`lock table ${schema}."IndexDeployment" in share row exclusive mode`.execute(
    trx,
  );
  await trx
    .updateTable("IndexCatalog")
    .set({ status: "suspended" })
    .where("tenant", "in", [tenant, ""])
    .where("status", "in", ["active", "building"])
    .execute();
  await trx
    .deleteFrom("IndexRoute")
    .where(
      "generation",
      "in",
      trx
        .selectFrom("IndexCatalog")
        .select("generation")
        .where("tenant", "in", [tenant, ""]),
    )
    .execute();
  if (keepCopies) {
    // The storage journal must still find old copies until retirement removes them.
    await trx
      .deleteFrom("IndexHostLease")
      .where(
        "binding",
        "in",
        trx
          .selectFrom("IndexDeployment")
          .select("binding")
          .where("tenant", "in", [tenant, ""]),
      )
      .execute();
    await trx
      .updateTable("IndexDeployment")
      .set({ deployed: false, revision: sql<string>`gen_random_uuid()::text` })
      .where("tenant", "in", [tenant, ""])
      .where("deployed", "=", true)
      .execute();
  } else {
    await trx
      .deleteFrom("IndexDeployment")
      .where("tenant", "in", [tenant, ""])
      .execute();
  }
}

async function rotate(
  trx: Transaction<Database>,
  tenant: string,
  store: string,
  incarnation: string,
  keepCopies = false,
) {
  await suspend(trx, tenant, keepCopies);
  await trx.deleteFrom("IndexBarrier").where("tenant", "=", tenant).execute();
  const fields = { store, incarnation, logIncarnation: crypto.randomUUID() };
  await trx
    .insertInto("IndexBarrierOrigin")
    .values({ tenant, ...fields })
    .onConflict((c) => c.column("tenant").doUpdateSet(fields))
    .execute();
}

export async function retireLocalPartition(
  db: Kysely<Database>,
  lease: LocalIndexLease,
) {
  await db.transaction().execute(async (trx) => {
    await lock(trx);
    const row = await trx
      .updateTable("IndexLocalPartition")
      .set({
        retired: true,
        epoch: sql<string>`epoch + 1`,
      })
      .where("owner", "=", lease.owner)
      .where("epoch", "=", lease.epoch)
      .where("retired", "=", false)
      .returning("epoch")
      .executeTakeFirst();
    if (!row) {
      // A lost commit acknowledgement can leave the exact retirement on disk.
      const prior = await trx
        .selectFrom("IndexLocalPartition")
        .select("epoch")
        .where("owner", "=", lease.owner)
        .where("retired", "=", true)
        .where("epoch", "=", String(BigInt(lease.epoch) + 1n))
        .executeTakeFirst();
      if (!prior) unavailable();
      return;
    }
    const { tenant } = lease.identity;
    await suspend(trx, tenant, true);
    await trx.deleteFrom("IndexBarrier").where("tenant", "=", tenant).execute();
  });
  await flushIndexStorage(db);
}

export async function localOrigin(
  db: Kysely<Database>,
  tenant: string,
  reset: boolean,
  host?: LocalIndexHost,
) {
  return db.transaction().execute(async (trx) => {
    if (await lock(trx)) unavailable();
    if (host?.local && reset) unavailable();
    const device = await claimLocalPartition(trx, tenant, host);
    if (
      await trx
        .selectFrom("IndexExportStore")
        .select("tenant")
        .where("recovery", "=", true)
        .limit(1)
        .executeTakeFirst()
    )
      unavailable();
    await trx
      .insertInto("IndexBarrierOrigin")
      .values({ tenant })
      .onConflict((conflict) => conflict.column("tenant").doNothing())
      .execute();
    const origin = await trx
      .selectFrom("IndexBarrierOrigin")
      .selectAll()
      .where("tenant", "=", tenant)
      .executeTakeFirstOrThrow();
    if (device) {
      await rotate(trx, tenant, origin.store, origin.incarnation, true);
      if (!device.current()) unavailable();
    }
    if (!reset) return { ...origin, local: device };
    const incarnation = crypto.randomUUID();
    await rotate(trx, tenant, origin.store, incarnation);
    return { ...origin, incarnation, local: device };
  });
}

export async function claim(
  db: Kysely<Database>,
  request: IndexRecoveryRequest,
  owner: RecoveryRow,
  rotated: boolean,
  host?: LocalIndexHost,
) {
  return db.transaction().execute(async (trx) => {
    const current = await lock(trx);
    const previous = request.previous;
    if (
      current
        ? current.tenant !== request.tenant ||
          current.store !== request.store ||
          current.writer !== previous?.writer ||
          current.incarnation !== previous.incarnation ||
          Number(current.epoch) !== previous.epoch ||
          Number(current.through) !== previous.through ||
          (current.challenge ?? undefined) !== previous.challenge
        : previous
    )
      unavailable();
    const device = await claimLocalPartition(trx, owner.tenant, host);
    await trx
      .insertInto("IndexRecovery")
      .values(owner)
      .onConflict((c) => c.column("tenant").doUpdateSet(owner))
      .execute();
    if (rotated) {
      await rotate(trx, owner.tenant, owner.store, owner.incarnation, !!device);
      await rebaseIndexTransactions(trx);
    } else {
      const origin = await trx
        .selectFrom("IndexBarrierOrigin")
        .select(["incarnation", "store"])
        .where("tenant", "=", owner.tenant)
        .executeTakeFirst();
      if (
        origin?.incarnation !== owner.incarnation ||
        origin.store !== owner.store
      )
        unavailable();
      if (device)
        await rotate(trx, owner.tenant, owner.store, owner.incarnation, true);
    }
    if (device && !device.current()) unavailable();
    return device;
  });
}

export async function closeWriter(
  db: Kysely<Database>,
  owner: RecoveryRow,
  clean: boolean,
) {
  const closed = await db.transaction().execute(async (trx) => {
    const held = await trx
      .selectFrom("IndexRecovery")
      .select("writer")
      .where("tenant", "=", owner.tenant)
      .where("writer", "=", owner.writer)
      .where("state", "=", "active")
      .forUpdate()
      .executeTakeFirst();
    if (!held) return;
    const pending = await trx
      .selectFrom("IndexRecoveryWrite")
      .select("reference")
      .where("tenant", "=", owner.tenant)
      .unionAll(
        trx
          .selectFrom("IndexErasureIntent")
          .select("documentId as reference")
          .where("tenant", "=", owner.tenant),
      )
      .unionAll(
        trx
          .selectFrom("IndexErasureReceipt")
          .select("documentId as reference")
          .where("tenant", "=", owner.tenant)
          .where("completedAt", "is", null),
      )
      .limit(1)
      .executeTakeFirst();
    const challenge = clean && !pending ? crypto.randomUUID() : undefined;
    if (
      await setState(
        trx,
        owner,
        "active",
        challenge ? "closed" : "recovering",
        challenge ?? null,
      )
    )
      return challenge;
  });
  if (closed) await flushIndexStorage(db);
  return closed;
}

export async function setState(
  db: Kysely<Database>,
  owner: RecoveryRow,
  before: RecoveryRow["state"],
  state: RecoveryRow["state"],
  challenge: string | null = null,
) {
  const result = await db
    .updateTable("IndexRecovery")
    .set({ state, challenge })
    .where("tenant", "=", owner.tenant)
    .where("writer", "=", owner.writer)
    .where("incarnation", "=", owner.incarnation)
    .where("epoch", "=", owner.epoch)
    .where("state", "=", before)
    .executeTakeFirst();
  return Number(result.numUpdatedRows) === 1;
}
