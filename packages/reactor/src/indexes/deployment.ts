import {
  acceptRestrictions,
  prohibitedLeases,
  type IndexRestrictionSet,
} from "./restrictions.js";
import { canonicalIndexJson, IndexQueryError } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import { v4 as uuid } from "uuid";
import type { Database } from "../core/types.js";
import { flushIndexStorage } from "./durability.js";
import type { InstalledIndex } from "./catalog.js";
import {
  installLockedGeneration,
  lockIndexRoutes,
  suspendLockedGeneration,
} from "./generations.js";
import { fenceStorage } from "./withdrawal.js";
import { enableIndexProtocol } from "./writer.js";
import {
  getIndexAdmission,
  guardLocalEpoch,
  isIndexStoreCurrent,
} from "./recovery/fence.js";

const renewalMs = 30_000;
const leaseMs = renewalMs * 3;
const expiration = sql<Date>`clock_timestamp()+${leaseMs}*interval '1 millisecond'`;

async function register(
  trx: Transaction<Database>,
  host: string,
  plan: InstalledIndex,
  journalRequired: boolean,
) {
  if (!plan.deployment) throw new IndexQueryError("INDEX_UNAVAILABLE");
  const { binding, deployment } = plan;
  if (plan.blocked) {
    const existing = await trx
      .updateTable("IndexDeployment")
      .set({ idleSince: null })
      .where("binding", "=", binding)
      .where("deployed", "=", true)
      .executeTakeFirst();
    if (!existing.numUpdatedRows) return false;
  } else {
    await trx
      .insertInto("IndexDeployment")
      .values({
        binding,
        ...deployment,
        dependencies: canonicalIndexJson(
          plan.handle.dependencies.map(
            ({ alias, documentType, version, paths }) => ({
              alias,
              documentType,
              version,
              paths,
            }),
          ),
        ),
        policyRevision: plan.policyRevision,
        journalRequired,
        authority: plan.authority ?? binding,
        deployed: true,
      })
      .onConflict((oc) =>
        oc
          .column("binding")
          .doUpdateSet({
            deployed: true,
            journalRequired: sql<boolean>`"IndexDeployment"."journalRequired" or excluded."journalRequired"`,
            idleSince: null,
            revision: sql<string>`gen_random_uuid()::text`,
          })
          .where((eb) =>
            eb.or([
              eb("IndexDeployment.deployed", "=", false),
              ...(journalRequired
                ? [eb("IndexDeployment.journalRequired", "=", false)]
                : []),
              eb("IndexDeployment.idleSince", "is not", null),
            ]),
          ),
      )
      .execute();
  }
  await trx
    .insertInto("IndexHostLease")
    .values({ binding, host, expiresAt: expiration })
    .onConflict((oc) =>
      oc.columns(["binding", "host"]).doUpdateSet({ expiresAt: expiration }),
    )
    .execute();
  if (!plan.blocked) await installLockedGeneration(trx, plan);
  return true;
}

async function withdraw(
  trx: Transaction<Database>,
  binding: string,
  host?: string,
) {
  const expired = sql<Date>`clock_timestamp()`;
  await trx
    .deleteFrom("IndexHostLease")
    .where("binding", "=", binding)
    .where((eb) =>
      host === undefined
        ? eb("expiresAt", "<=", expired)
        : eb.or([eb("host", "=", host), eb("expiresAt", "<=", expired)]),
    )
    .execute();
  const other = await trx
    .selectFrom("IndexHostLease")
    .select("host")
    .where("binding", "=", binding)
    .limit(1)
    .executeTakeFirst();
  if (other) return;
  await trx
    .updateTable("IndexDeployment")
    .set({ deployed: false, revision: sql<string>`gen_random_uuid()::text` })
    .where("binding", "=", binding)
    .execute();
  await suspendLockedGeneration(trx, binding);
}

function unclaimed(db: Kysely<Database>, tenant: string) {
  return db
    .selectFrom("IndexDeployment")
    .select(["binding", "idleSince"])
    .where("tenant", "=", tenant)
    .where("deployed", "=", true)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom("IndexHostLease")
            .select("host")
            .whereRef("IndexHostLease.binding", "=", "IndexDeployment.binding")
            .where("expiresAt", ">", sql<Date>`clock_timestamp()`),
        ),
      ),
    );
}

export async function retireUnclaimed(db: Kysely<Database>, tenant: string) {
  const rows = await unclaimed(db, tenant)
    .orderBy(sql`"idleSince" asc nulls first`)
    .orderBy("binding")
    .limit(32)
    .execute();
  if (!rows.length) return false;
  await db.transaction().execute(async (trx) => {
    await lockIndexRoutes(trx);
    if (!isIndexStoreCurrent(db))
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    const work = await unclaimed(trx, tenant)
      .where(
        "binding",
        "in",
        rows.map((row) => row.binding),
      )
      .select(
        sql<boolean>`"idleSince" < clock_timestamp()-${leaseMs}*interval '1 millisecond'`.as(
          "elapsed",
        ),
      )
      .orderBy("binding")
      .forUpdate()
      .execute();
    for (const { binding, idleSince, elapsed } of work) {
      if (elapsed) await withdraw(trx, binding);
      else if (idleSince === null)
        await trx
          .updateTable("IndexDeployment")
          .set({ idleSince: sql<Date>`clock_timestamp()` })
          .where("binding", "=", binding)
          .execute();
    }
  });
  return true;
}

export class IndexDeployments {
  private readonly host = uuid();
  private owned = new Map<string, InstalledIndex>();
  private refused = new Set<string>();
  private renewAt = 0;

  constructor(private readonly database: Kysely<Database>) {}

  accepted(binding: string) {
    return this.owned.has(binding) && !this.refused.has(binding);
  }

  async reconcile(
    plans: Iterable<InstalledIndex>,
    revoked: readonly InstalledIndex[] = [],
    journalRequired = false,
    restrictions?: IndexRestrictionSet,
  ) {
    const next = new Map<string, InstalledIndex>();
    const forbidden = new Map<string, InstalledIndex>(
      revoked.map((plan) => [plan.binding, plan]),
    );
    for (const plan of plans) {
      if (plan.blocked === "ACCESS") forbidden.set(plan.binding, plan);
      else if (plan.blocked !== "LOCAL") next.set(plan.binding, plan);
    }
    if (
      !next.size &&
      !this.owned.size &&
      !forbidden.size &&
      !restrictions?.rules.length
    )
      return [];
    const bindings = [
      ...new Set([...next.keys(), ...this.owned.keys()]),
    ].sort();
    const refused = new Set<string>();
    const withdrawals = await this.database
      .transaction()
      .execute(async (trx) => {
        if (getIndexAdmission(this.database)?.local)
          await guardLocalEpoch(this.database, trx);
        await lockIndexRoutes(trx);
        if (next.size) await enableIndexProtocol(trx);
        if (!isIndexStoreCurrent(this.database))
          throw new IndexQueryError("INDEX_UNAVAILABLE");
        const records = restrictions
          ? await acceptRestrictions(trx, restrictions, journalRequired)
          : [];
        for (const plan of forbidden.values())
          records.push(await fenceStorage(trx, plan, journalRequired));
        const prohibited = restrictions
          ? undefined
          : await prohibitedLeases(trx, next.values());
        const candidates = [...next.values()].map(
          (plan) => plan.authority ?? plan.binding,
        );
        const withdrawn = candidates.length
          ? await trx
              .selectFrom("IndexWithdrawal")
              .select("authority")
              .where("authority", "in", candidates)
              .execute()
          : [];
        const denied = new Set(withdrawn.map((row) => row.authority));
        for (const binding of bindings) {
          const plan = next.get(binding);
          if (
            plan &&
            (prohibited?.has(binding) || denied.has(plan.authority ?? binding))
          ) {
            refused.add(binding);
            next.delete(binding);
          } else if (plan) {
            if (!(await register(trx, this.host, plan, journalRequired)))
              next.delete(binding);
          } else await withdraw(trx, binding, this.host);
        }
        if (!isIndexStoreCurrent(this.database))
          throw new IndexQueryError("INDEX_UNAVAILABLE");
        return records;
      });
    await flushIndexStorage(this.database);
    this.renewAt = performance.now() + renewalMs;
    this.owned = next;
    this.refused = refused;
    return withdrawals;
  }

  async renew() {
    if (
      !this.owned.size ||
      performance.now() < this.renewAt ||
      !isIndexStoreCurrent(this.database)
    )
      return;
    const { numUpdatedRows } = await this.database
      .updateTable("IndexHostLease")
      .set({ expiresAt: expiration })
      .where("host", "=", this.host)
      .where("binding", "in", [...this.owned.keys()])
      .where("expiresAt", ">", sql<Date>`clock_timestamp()`)
      .executeTakeFirst();
    if (Number(numUpdatedRows) !== this.owned.size)
      await this.reconcile(this.owned.values());
    this.renewAt = performance.now() + renewalMs;
  }

  valid(binding: string) {
    return this.database
      .selectFrom("IndexHostLease")
      .select("binding")
      .where("host", "=", this.host)
      .where("binding", "=", binding)
      .where("expiresAt", ">", sql<Date>`clock_timestamp()`);
  }

  async release() {
    if (!this.owned.size) return;
    await this.database
      .deleteFrom("IndexHostLease")
      .where("host", "=", this.host)
      .execute();
    this.owned.clear();
  }
}
