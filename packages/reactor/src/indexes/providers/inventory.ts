import { indexDigest, IndexQueryError } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import { unavailable } from "./contract.js";
import type { IndexProviderOrigin } from "./schema.js";
import type { IndexProviderProof } from "./types.js";

interface RecoveryRoot {
  identity: string;
  tenant: string | null;
  store: string | null;
  incarnation: string | null;
  position: number;
}

export interface IndexProviderCheckpoint extends IndexProviderOrigin {
  readonly identity: string;
  readonly position: number;
}

export interface RecoveryGrant {
  id: string;
  approval: string;
  destination: string;
  choice: string | null;
  revoked: boolean;
}

export interface RegisteredCopy extends IndexProviderProof {
  readonly source: string;
  readonly destination: string;
  readonly approval: string;
  readonly incarnation: string;
}

export interface RecoveryCopy extends RegisteredCopy {
  erased: string | null;
}

interface RecoveryPurge {
  source: string;
  purge: string;
  confirmed: boolean;
}

export interface IndexProviderInventoryDatabase {
  ProviderRecoveryRoot: RecoveryRoot;
  ProviderRecoveryEpoch: { incarnation: string };
  ProviderRecoveryGrant: RecoveryGrant;
  ProviderRecoveryCopy: RecoveryCopy;
  ProviderRecoveryPurge: RecoveryPurge;
}

type InventoryTransaction = Transaction<IndexProviderInventoryDatabase>;

export function sourceReference(
  origin: IndexProviderOrigin,
  documentId: string,
) {
  return indexDigest([origin.tenant, origin.store, documentId]);
}

export class IndexProviderInventory {
  private position = 0;

  constructor(
    private readonly db: Kysely<IndexProviderInventoryDatabase>,
    readonly identity: string,
    private readonly verify: (checkpoint: IndexProviderCheckpoint) => boolean,
  ) {
    if (!identity.trim()) unavailable();
  }

  async provision(): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx.schema
        .createTable("ProviderRecoveryRoot")
        .addColumn("identity", "text", (c) => c.primaryKey())
        .addColumn("tenant", "text")
        .addColumn("store", "text")
        .addColumn("incarnation", "text")
        .addColumn("position", "integer", (c) => c.notNull())
        .execute();
      await trx.schema
        .createTable("ProviderRecoveryEpoch")
        .addColumn("incarnation", "text", (c) => c.primaryKey())
        .execute();
      await trx.schema
        .createTable("ProviderRecoveryGrant")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("approval", "text", (c) => c.notNull().unique())
        .addColumn("destination", "text", (c) => c.notNull())
        .addColumn("choice", "text", (c) => c.unique())
        .addColumn("revoked", "boolean", (c) => c.notNull())
        .execute();
      await trx.schema
        .createTable("ProviderRecoveryCopy")
        .addColumn("resource", "text", (c) => c.primaryKey())
        .addColumn("source", "text", (c) => c.notNull())
        .addColumn("destination", "text", (c) => c.notNull())
        .addColumn("incarnation", "text", (c) => c.notNull())
        .addColumn("approval", "text", (c) => c.notNull())
        .addColumn("revision", "integer", (c) => c.notNull())
        .addColumn("checksum", "text")
        .addColumn("erased", "text")
        .execute();
      await trx.schema
        .createIndex("provider_recovery_destination")
        .on("ProviderRecoveryCopy")
        .columns(["destination", "resource"])
        .execute();
      await trx.schema
        .createIndex("provider_recovery_source")
        .on("ProviderRecoveryCopy")
        .columns(["source", "resource"])
        .execute();
      await trx.schema
        .createTable("ProviderRecoveryPurge")
        .addColumn("source", "text", (c) => c.primaryKey())
        .addColumn("purge", "text", (c) => c.notNull())
        .addColumn("confirmed", "boolean", (c) => c.notNull())
        .execute();
      await trx
        .insertInto("ProviderRecoveryRoot")
        .values({
          identity: this.identity,
          tenant: null,
          store: null,
          incarnation: null,
          position: 0,
        })
        .execute();
    });
  }

  async bind(origin: IndexProviderOrigin, grants: readonly RecoveryGrant[]) {
    return this.change(
      origin,
      async (trx) => {
        const prior = await trx
          .selectFrom("ProviderRecoveryGrant")
          .selectAll()
          .execute();
        const active = new Set<string>();
        for (const grant of grants) {
          const known = prior.find((row) => row.id === grant.id);
          if (known && known.approval !== grant.approval) unavailable();
          if (
            grant.choice &&
            prior.some(
              (row) =>
                row.choice === grant.choice && row.approval !== grant.approval,
            )
          ) {
            throw new IndexQueryError("INDEX_INVALID_QUERY");
          }
          if (!known)
            await trx
              .insertInto("ProviderRecoveryGrant")
              .values(grant)
              .execute();
          if (!known?.revoked) active.add(grant.approval);
        }
        const stale = prior.filter(
          (row) => !row.revoked && !active.has(row.approval),
        );
        if (stale.length)
          await trx
            .updateTable("ProviderRecoveryGrant")
            .set({ revoked: true })
            .where(
              "approval",
              "in",
              stale.map((row) => row.approval),
            )
            .execute();
        return active;
      },
      true,
    );
  }

  async authorize(origin: IndexProviderOrigin, approval: string) {
    return (await this.revoked(origin, approval)) === false;
  }

  async revoked(origin: IndexProviderOrigin, approval: string) {
    await this.check(origin);
    const row = await this.db
      .selectFrom("ProviderRecoveryGrant")
      .select("revoked")
      .where("approval", "=", approval)
      .executeTakeFirst();
    return row?.revoked;
  }

  async unresolvedDestinations(origin: IndexProviderOrigin) {
    await this.check(origin);
    const rows = await this.db
      .selectFrom("ProviderRecoveryCopy")
      .select("destination")
      .where("erased", "is", null)
      .distinct()
      .execute();
    return rows.map((row) => row.destination);
  }

  async withdraw(origin: IndexProviderOrigin, approval: string) {
    await this.change(origin, async (trx) => {
      await trx
        .updateTable("ProviderRecoveryGrant")
        .set({ revoked: true })
        .where("approval", "=", approval)
        .execute();
    });
  }

  async register(origin: IndexProviderOrigin, copy: RegisteredCopy) {
    return this.change(origin, async (trx) => {
      const grant = await trx
        .selectFrom("ProviderRecoveryGrant")
        .select("revoked")
        .where("approval", "=", copy.approval)
        .where("destination", "=", copy.destination)
        .executeTakeFirst();
      if (
        grant?.revoked !== false ||
        copy.incarnation !== origin.incarnation ||
        !copy.checksum
      )
        return false;
      const purge = await trx
        .selectFrom("ProviderRecoveryPurge")
        .select("source")
        .where("source", "=", copy.source)
        .executeTakeFirst();
      if (purge) return false;
      const prior = await trx
        .selectFrom("ProviderRecoveryCopy")
        .selectAll()
        .where("resource", "=", copy.resource)
        .executeTakeFirst();
      if (!prior) {
        await trx
          .insertInto("ProviderRecoveryCopy")
          .values({ ...copy, erased: null })
          .execute();
        return true;
      }
      if (
        !sameResource(prior, copy) ||
        !prior.checksum ||
        prior.revision > copy.revision
      )
        return false;
      if (prior.revision === copy.revision) {
        if (prior.checksum !== copy.checksum) unavailable();
        return true;
      }
      await trx
        .updateTable("ProviderRecoveryCopy")
        .set({ revision: copy.revision, checksum: copy.checksum })
        .where("resource", "=", copy.resource)
        .execute();
      return true;
    });
  }

  async fence(origin: IndexProviderOrigin, copy: RegisteredCopy) {
    return this.change(origin, async (trx) => {
      const previous = await trx
        .selectFrom("ProviderRecoveryCopy")
        .selectAll()
        .where("resource", "=", copy.resource)
        .executeTakeFirst();
      if (previous && !sameResource(previous, copy)) unavailable();
      if (previous?.checksum === null) return previous;
      const revision = Math.max(
        (previous?.revision ?? 0) + 1,
        copy.revision + Number(copy.checksum !== null),
      );
      const fence: RecoveryCopy = {
        ...copy,
        revision,
        checksum: null,
        erased: null,
      };
      await trx
        .insertInto("ProviderRecoveryCopy")
        .values(fence)
        .onConflict((c) =>
          c
            .column("resource")
            .doUpdateSet({ revision, checksum: null, erased: null }),
        )
        .execute();
      return fence;
    });
  }

  async acknowledge(
    origin: IndexProviderOrigin,
    fence: RecoveryCopy,
    incarnation: string,
  ) {
    await this.change(origin, async (trx) => {
      const result = await trx
        .updateTable("ProviderRecoveryCopy")
        .set({ erased: incarnation })
        .where("resource", "=", fence.resource)
        .where("revision", "=", fence.revision)
        .where("checksum", "is", null)
        .executeTakeFirst();
      if (result.numUpdatedRows !== 1n) unavailable();
    });
  }

  async *copies(
    origin: IndexProviderOrigin,
    filter: { destination?: string; source?: string; approval?: string },
  ) {
    let after = "";
    for (;;) {
      await this.check(origin);
      const rows = await this.db
        .selectFrom("ProviderRecoveryCopy")
        .selectAll()
        .$if(filter.destination !== undefined, (q) =>
          q.where("destination", "=", filter.destination!),
        )
        .$if(filter.source !== undefined, (q) =>
          q.where("source", "=", filter.source!),
        )
        .$if(filter.approval !== undefined, (q) =>
          q.where("approval", "=", filter.approval!),
        )
        .where("resource", ">", after)
        .orderBy("resource")
        .limit(128)
        .execute();
      yield* rows;
      if (rows.length < 128) return;
      after = rows[rows.length - 1].resource;
    }
  }

  async covers(
    origin: IndexProviderOrigin,
    records: readonly RegisteredCopy[],
  ) {
    await this.check(origin);
    if (!records.length) return true;
    const copies = await this.db
      .selectFrom("ProviderRecoveryCopy as c")
      .innerJoin("ProviderRecoveryGrant as g", "g.approval", "c.approval")
      .leftJoin("ProviderRecoveryPurge as p", "p.source", "c.source")
      .where("p.source", "is", null)
      .where("g.revoked", "=", false)
      .where(
        "c.resource",
        "in",
        records.map((r) => r.resource),
      )
      .selectAll("c")
      .execute();
    const byResource = new Map(copies.map((row) => [row.resource, row]));
    return records.every((record) => {
      const copy = byResource.get(record.resource);
      return (
        copy &&
        sameResource(copy, record) &&
        copy.revision === record.revision &&
        copy.checksum !== null &&
        copy.checksum === record.checksum &&
        copy.incarnation === origin.incarnation
      );
    });
  }

  async preparePurge(
    origin: IndexProviderOrigin,
    documentId: string,
    purge: string,
  ) {
    const source = sourceReference(origin, documentId);
    if (!purge || !documentId) unavailable();
    await this.change(origin, async (trx) => {
      await trx
        .insertInto("ProviderRecoveryPurge")
        .values({ source, purge, confirmed: false })
        .onConflict((c) => c.column("source").doNothing())
        .execute();
      const row = await trx
        .selectFrom("ProviderRecoveryPurge")
        .select("purge")
        .where("source", "=", source)
        .executeTakeFirstOrThrow();
      if (row.purge !== purge) unavailable();
    });
  }

  async confirmPurge(
    origin: IndexProviderOrigin,
    documentId: string,
    purge: string,
  ) {
    await this.change(origin, async (trx) => {
      const result = await trx
        .updateTable("ProviderRecoveryPurge")
        .set({ confirmed: true })
        .where("source", "=", sourceReference(origin, documentId))
        .where("purge", "=", purge)
        .executeTakeFirst();
      if (result.numUpdatedRows !== 1n) unavailable();
    });
  }

  async purge(origin: IndexProviderOrigin, documentId: string) {
    await this.check(origin);
    return this.db
      .selectFrom("ProviderRecoveryPurge")
      .selectAll()
      .where("source", "=", sourceReference(origin, documentId))
      .executeTakeFirst();
  }

  async quarantined(
    origin: IndexProviderOrigin,
    documentIds: readonly string[],
  ) {
    const blocked = new Set<string>();
    if (!documentIds.length) return blocked;
    await this.check(origin);
    const ids = new Map<string, string>(
      documentIds.map((id) => [sourceReference(origin, id), id]),
    );
    const sources = [...ids.keys()];
    for (let i = 0; i < sources.length; i += 512) {
      const rows = await this.db
        .selectFrom("ProviderRecoveryPurge")
        .select("source")
        .where("source", "in", sources.slice(i, i + 512))
        .execute();
      for (const row of rows) blocked.add(ids.get(row.source)!);
    }
    return blocked;
  }

  async check(origin: IndexProviderOrigin) {
    const root = await this.db
      .selectFrom("ProviderRecoveryRoot")
      .selectAll()
      .where("identity", "=", this.identity)
      .executeTakeFirst();
    if (
      !root ||
      !root.tenant ||
      !root.store ||
      root.incarnation !== origin.incarnation
    )
      unavailable();
    this.assertCurrent(origin, root);
  }

  private assertCurrent(origin: IndexProviderOrigin, root: RecoveryRoot) {
    const { position, identity, tenant, store } = root;
    if (tenant && (tenant !== origin.tenant || store !== origin.store))
      unavailable();
    if (
      !Number.isSafeInteger(position) ||
      position < this.position ||
      this.verify({ ...origin, identity, position }) !== true
    )
      unavailable();
    this.position = position;
  }

  private async change<T>(
    origin: IndexProviderOrigin,
    run: (trx: InventoryTransaction) => Promise<T>,
    activate = false,
  ): Promise<T> {
    const result = await this.db.transaction().execute(async (trx) => {
      const root = await trx
        .selectFrom("ProviderRecoveryRoot")
        .selectAll()
        .where("identity", "=", this.identity)
        .forUpdate()
        .executeTakeFirst();
      if (!root) unavailable();
      this.assertCurrent(origin, root);
      const { tenant, store, incarnation } = origin;
      if (root.incarnation !== incarnation) {
        if (!activate || !incarnation) unavailable();
        const prior = await trx
          .selectFrom("ProviderRecoveryEpoch")
          .select("incarnation")
          .where("incarnation", "=", incarnation)
          .executeTakeFirst();
        if (prior) unavailable();
        await trx
          .insertInto("ProviderRecoveryEpoch")
          .values({ incarnation })
          .execute();
      }
      const value = await run(trx);
      await trx
        .updateTable("ProviderRecoveryRoot")
        .set({
          tenant,
          store,
          incarnation,
          position: sql<number>`position + 1`,
        })
        .where("identity", "=", this.identity)
        .execute();
      return { value, position: root.position + 1 };
    });
    this.position = Math.max(this.position, result.position);
    await this.check(origin);
    return result.value;
  }
}

function sameResource(a: RegisteredCopy, b: RegisteredCopy) {
  return (
    a.resource === b.resource &&
    a.incarnation === b.incarnation &&
    a.destination === b.destination &&
    a.approval === b.approval &&
    a.source === b.source
  );
}
