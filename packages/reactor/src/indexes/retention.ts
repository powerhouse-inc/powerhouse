import { scheduleMaintenance } from "./deadline.js";
import { defaultIndexLimits, IndexQueryError } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import { v4 as uuid } from "uuid";
import type { Database } from "../core/types.js";
import { invalidatePlanPositions, invalidatePositions } from "./cursors.js";
import type { ModelIndexReadModel } from "./read-model.js";
import { isIndexStoreCurrent } from "./recovery/fence.js";

const maxPositionMs = defaultIndexLimits.snapshotLifetimeMs;
const releaseWindowMs = maxPositionMs + defaultIndexLimits.maxTimeoutMs;
const registrationMs = releaseWindowMs + defaultIndexLimits.maxTimeoutMs;
const now = sql<Date>`clock_timestamp()`;

type Notice =
  | { kind: "purge"; id: string }
  | {
      kind: "storage";
      id: string;
      tenant: string;
      bindings: readonly string[];
    };

export class IndexRetention {
  private readonly host = uuid();
  private renewAt = 0;
  private enrolling?: Promise<void>;
  private stopped = false;
  private draining?: Promise<void>;
  private requested = false;
  private timer?: ReturnType<typeof setTimeout>;
  private serial = 0;

  constructor(private readonly store: ModelIndexReadModel) {}

  get revision() {
    return this.serial;
  }

  requireOpen() {
    if (this.stopped) throw new IndexQueryError("INDEX_UNAVAILABLE");
  }

  async reserve(signal: AbortSignal) {
    signal.throwIfAborted();
    this.requireOpen();
    if (performance.now() >= this.renewAt) {
      this.enrolling ??= this.enroll().finally(() => {
        this.enrolling = undefined;
      });
      await this.enrolling;
    }
    signal.throwIfAborted();
    if (this.stopped || performance.now() >= this.renewAt)
      throw new IndexQueryError("INDEX_UNAVAILABLE");
  }

  private async enroll() {
    const { database, policy } = this.store;
    const requested = performance.now();
    const expiresAt = sql<Date>`clock_timestamp()+${registrationMs}*interval '1 millisecond'`;
    await database
      .insertInto("IndexRetentionHost")
      .values({ host: this.host, tenant: policy.tenant, expiresAt })
      .onConflict((conflict) =>
        conflict.column("host").doUpdateSet({ expiresAt }),
      )
      .execute();
    this.renewAt = requested + registrationMs - releaseWindowMs;
    this.schedule();
  }

  private schedule() {
    if (
      this.stopped ||
      !this.renewAt ||
      this.timer ||
      performance.now() >= this.renewAt + releaseWindowMs
    )
      return;
    this.timer = scheduleMaintenance(() => this.wake(), 5000);
  }

  // A journal, provider, or projection callback may stall independently of
  // the local snapshots we can still invalidate and acknowledge.
  wake() {
    if (this.stopped) return;
    if (this.draining) {
      this.requested = true;
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.requested = false;
    this.draining = this.drain()
      .then(
        (more) => {
          if (more) this.requested = true;
        },
        () => this.schedule(),
      )
      .finally(() => {
        this.draining = undefined;
        if (this.requested) this.wake();
        else this.schedule();
      });
  }

  private invalidate(notice: Notice) {
    this.serial++;
    if (notice.kind === "purge") invalidatePositions(this.store, notice.id);
    else
      for (const binding of notice.bindings)
        invalidatePlanPositions(this.store, binding);
  }

  async release(notice: Notice): Promise<boolean> {
    const { database } = this.store;
    return database.transaction().execute(async (trx) => {
      if (!isIndexStoreCurrent(database)) return false;
      const { id, kind } = notice;
      const claim =
        kind === "purge"
          ? trx
              .updateTable("IndexErasure")
              .set({ retentionStarted: true })
              .where("documentId", "=", id)
              .where("retentionStarted", "=", false)
              .executeTakeFirst()
          : trx
              .updateTable("IndexWithdrawal")
              .set({ retentionStarted: true })
              .where("authority", "=", id)
              .where("retentionStarted", "=", false)
              .executeTakeFirst();
      const { numUpdatedRows } = await claim;
      if (numUpdatedRows) await this.notify(trx, notice);
      const removed = await this.acknowledge(trx, kind, id);
      if (numUpdatedRows || removed.some((row) => row.host === this.host))
        this.invalidate(notice);
      const remaining = await trx
        .selectFrom("IndexRetentionHold")
        .select("host")
        .where("kind", "=", kind)
        .where("subject", "=", id)
        .where("expiresAt", ">", now)
        .limit(1)
        .executeTakeFirst();
      return !remaining;
    });
  }

  private async notify(trx: Transaction<Database>, notice: Notice) {
    const peers = trx
      .selectFrom("IndexRetentionHost")
      .select([
        "host",
        "expiresAt",
        sql<"purge" | "storage">`${notice.kind}::text`.as("kind"),
        sql<string>`${notice.id}::text`.as("subject"),
      ])
      .where("host", "!=", this.host)
      .where("expiresAt", ">", now)
      .forKeyShare();
    await trx
      .insertInto("IndexRetentionHold")
      .columns(["host", "expiresAt", "kind", "subject"])
      .expression(
        notice.kind === "storage"
          ? peers.where("tenant", "=", notice.tenant)
          : peers,
      )
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }

  private async acknowledge(
    db: Kysely<Database>,
    kind: Notice["kind"],
    id: string,
  ) {
    return db
      .deleteFrom("IndexRetentionHold")
      .where("kind", "=", kind)
      .where("subject", "=", id)
      .where((eb) =>
        eb.or([eb("host", "=", this.host), eb("expiresAt", "<=", now)]),
      )
      .returning("host")
      .execute();
  }

  private async releaseQueued() {
    const { database, policy } = this.store;
    const withdrawals = database
      .selectFrom("IndexWithdrawal")
      .select(["authority as id", "bindings"])
      .where("tenant", "=", policy.tenant)
      .where("completedAt", "is", null)
      .where("retentionStarted", "=", sql<boolean>`false`)
      .orderBy("authority")
      .limit(16);
    const purges = database
      .selectFrom("IndexErasure")
      .select(["documentId as id", sql<null>`null::text[]`.as("bindings")])
      .where("retentionStarted", "=", sql<boolean>`false`)
      .orderBy("documentId")
      .limit(32);
    const rows = await database
      .selectFrom(withdrawals.as("storage"))
      .select(["id", sql<string[] | null>`bindings`.as("bindings")])
      .unionAll(database.selectFrom(purges.as("purge")).selectAll())
      .execute();
    let released = 0;
    for (const { id, bindings } of rows) {
      if (this.stopped) return false;
      try {
        await this.release(
          bindings
            ? { kind: "storage", tenant: policy.tenant, id, bindings }
            : { kind: "purge", id },
        );
        released++;
      } catch {
        continue;
      }
    }
    return released > 0 && rows.length >= 16;
  }

  async drain() {
    const { database } = this.store;
    if (!isIndexStoreCurrent(database)) return false;
    if (!this.renewAt) return this.releaseQueued();
    const notices = await database
      .selectFrom("IndexRetentionHold")
      .select(["kind", "subject"])
      .where("host", "=", this.host)
      .orderBy("expiresAt")
      .limit(64)
      .execute();
    for (const { kind, subject: id } of notices) {
      if (this.stopped) return false;
      if (kind === "purge") this.invalidate({ kind, id });
      else {
        const withdrawal = await database
          .selectFrom("IndexWithdrawal")
          .select(["tenant", "bindings"])
          .where("authority", "=", id)
          .executeTakeFirstOrThrow();
        this.invalidate({ kind, id, ...withdrawal });
      }
      await this.acknowledge(database, kind, id);
    }
    return (await this.releaseQueued()) || notices.length === 64;
  }

  async close() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.serial++;
    invalidatePositions(this.store);
    await Promise.allSettled([this.enrolling, this.draining]);
    if (this.renewAt)
      await this.store.database
        .deleteFrom("IndexRetentionHost")
        .where("host", "=", this.host)
        .execute();
  }
}
