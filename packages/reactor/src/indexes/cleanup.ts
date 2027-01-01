import { scheduleMaintenance, withDeadline } from "./deadline.js";
import { flushIndexStorage } from "./durability.js";
import { retireUnclaimed } from "./deployment.js";
import { drainStorageWithdrawals } from "./withdrawal.js";
import { advanceHistoryPurge } from "./history/index.js";
import { advanceRetirement } from "./retirement.js";
import { prepareErasure, confirmErasure } from "./erasure-journal.js";
import { isIndexStoreCurrent } from "./recovery/fence.js";
import { registerErasureWorker } from "./erasure-intent.js";
import { advanceCandidatePurges } from "./materialized/index.js";
import { pruneIndexAdvances } from "./cuts.js";
import { sql } from "kysely";
import { drainIndexHistoryPurges } from "./history/purge.js";
import type { ModelIndexReadModel } from "./read-model.js";

export class IndexCleanup {
  private readonly controller = new AbortController();
  private running?: Promise<void>;
  private nextSweep = 0;
  private observingDeployments = false;
  private advancesPending = false;
  private requested = false;
  private retry?: ReturnType<typeof setTimeout>;
  private unregister?: () => void;
  private readonly checks = new Map<string, Promise<boolean>>();

  constructor(private readonly store: ModelIndexReadModel) {}

  start() {
    const { database, providers, policy } = this.store;
    if (providers || policy.recovery?.mode === "protected") {
      this.unregister = registerErasureWorker(database, () => this.wake());
    }
    this.wake();
  }

  wake() {
    if (this.controller.signal.aborted) return;
    this.store.retention.wake();
    this.requested = true;
    if (this.running) return;
    this.requested = false;
    if (this.retry) clearTimeout(this.retry);
    this.retry = undefined;
    this.running = this.drain()
      .catch(() => this.schedule())
      .finally(() => {
        this.running = undefined;
        if (this.requested) this.wake();
      });
  }

  /** Ordinary progress shares the next sweep. A steady stream of writes must never postpone it. */
  schedule() {
    if (this.controller.signal.aborted || this.retry) return;
    this.retry = scheduleMaintenance(() => {
      this.retry = undefined;
      this.wake();
    }, 5000);
  }

  private async prepare() {
    const { providers, database, policy } = this.store;
    if (!providers && policy.recovery?.mode !== "protected") return;
    const pending = await database
      .selectFrom("IndexErasureIntent")
      .select(["documentId", "requestId"])
      .where("tenant", "=", policy.tenant)
      .where("preparedAt", "is", null)
      .orderBy(sql`"attemptedAt" asc nulls first`)
      .orderBy("queuedAt")
      .limit(32)
      .execute();
    if (!pending.length) return;
    await flushIndexStorage(database);
    for (const { documentId, requestId } of pending) {
      if (this.controller.signal.aborted) return;
      const update = database
        .updateTable("IndexErasureIntent")
        .where("documentId", "=", documentId)
        .where("tenant", "=", policy.tenant)
        .where("requestId", "=", requestId)
        .where("preparedAt", "is", null);
      await update.set({ attemptedAt: sql<Date>`clock_timestamp()` }).execute();
      try {
        const ready = await withDeadline(
          { signal: this.controller.signal, options: {} },
          (signal) => prepareErasure(this.store, documentId, requestId, signal),
        );
        if (!ready) this.schedule();
      } catch {
        this.schedule();
        continue;
      }
    }
    if (pending.length === 32) this.schedule();
  }

  private async drain() {
    const { database, policy } = this.store;
    if (!isIndexStoreCurrent(database)) return;
    if (this.advancesPending || this.nextSweep <= Date.now()) {
      this.advancesPending = await pruneIndexAdvances(database);
      if (this.advancesPending) this.requested = true;
    }
    if (this.nextSweep <= Date.now()) {
      await database
        .deleteFrom("IndexRetentionHost")
        .where("expiresAt", "<=", sql<Date>`clock_timestamp()`)
        .execute();
      await database
        .deleteFrom("IndexHostLease")
        .where("expiresAt", "<=", sql<Date>`clock_timestamp()`)
        .execute();
      this.observingDeployments = await retireUnclaimed(
        database,
        policy.tenant,
      );
      this.nextSweep = Date.now() + 10_000;
    }
    if (this.observingDeployments) this.schedule();
    await this.prepare();
    if (
      await drainStorageWithdrawals(
        database,
        policy,
        this.controller.signal,
        this.store.retention,
      )
    )
      this.schedule();
    const progress = await advanceCandidatePurges(database);
    if (policy.history) {
      const history = policy.history;
      await withDeadline(
        { signal: this.controller.signal, options: {} },
        (signal) =>
          drainIndexHistoryPurges(database, policy.tenant, history, signal),
      ).catch(() => this.schedule());
    }
    const requests = await database
      .selectFrom("IndexErasure")
      .select("documentId")
      .orderBy(sql`"attemptedAt" asc nulls first`)
      .orderBy("queuedAt")
      .limit(32)
      .execute();
    for (const row of requests) {
      if (this.controller.signal.aborted) return;
      if (!(await this.complete(row.documentId).catch(() => false)))
        this.schedule();
    }
    if (progress) {
      while (
        !this.controller.signal.aborted &&
        (await advanceCandidatePurges(database))
      ) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      this.requested = true;
    } else if (requests.length === 32) this.schedule();
    if (
      !this.controller.signal.aborted &&
      (await advanceRetirement(database, policy.tenant))
    ) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      this.requested = true;
    }
  }

  complete(documentId: string): Promise<boolean> {
    if (this.controller.signal.aborted) return Promise.resolve(false);
    const previous = this.checks.get(documentId);
    if (previous) return previous;
    const check = this.settle(documentId).finally(() => {
      this.checks.delete(documentId);
    });
    this.checks.set(documentId, check);
    return check;
  }

  private async settle(documentId: string) {
    const { database } = this.store;
    const marker = await database
      .selectFrom("document_purges")
      .select("requestId")
      .where("documentId", "=", documentId)
      .executeTakeFirst();
    if (!marker) return false;
    const released = await this.store.retention.release({
      kind: "purge",
      id: documentId,
    });
    await database
      .updateTable("IndexErasure")
      .set({ attemptedAt: sql<Date>`clock_timestamp()` })
      .where("documentId", "=", documentId)
      .execute();
    const more = await advanceHistoryPurge(database, documentId);
    if (more) this.requested = true;
    const recorded = await withDeadline(
      { signal: this.controller.signal, options: {} },
      (signal) =>
        confirmErasure(this.store, documentId, marker.requestId, signal),
    );
    if (!recorded || more || !released) return false;
    const complete = await database.transaction().execute(async (trx) => {
      const debt = await trx
        .selectFrom("IndexErasure")
        .select("requestId")
        .where("documentId", "=", documentId)
        .forUpdate()
        .executeTakeFirst();
      if (debt && debt.requestId !== marker.requestId) return false;
      const blocked = await trx
        .selectFrom("IndexErasureProbe")
        .select("documentId")
        .where("documentId", "=", documentId)
        .unionAll(
          trx
            .selectFrom("IndexErasureReceipt")
            .select("documentId")
            .where("documentId", "=", documentId)
            .where("completedAt", "is", null),
        )
        .unionAll(
          trx
            .selectFrom("IndexHistoryCleanup")
            .select("documentId")
            .where("documentId", "=", documentId),
        )
        .unionAll(
          trx
            .selectFrom("IndexProviderOutbox")
            .select("documentId")
            .where("documentId", "=", documentId),
        )
        .unionAll(
          trx
            .selectFrom("IndexHistoryPurge")
            .select("documentId")
            .where("documentId", "=", documentId),
        )
        .unionAll(
          trx
            .selectFrom("IndexInput")
            .select("documentId")
            .where("documentId", "=", documentId),
        )
        .limit(1)
        .executeTakeFirst();
      if (blocked) return false;
      if (debt)
        await trx
          .deleteFrom("IndexErasure")
          .where("documentId", "=", documentId)
          .where("requestId", "=", marker.requestId)
          .execute();
      return true;
    });
    if (complete) await flushIndexStorage(database);
    return complete;
  }

  async shutdown() {
    this.unregister?.();
    this.controller.abort();
    if (this.retry) clearTimeout(this.retry);
    await Promise.allSettled([this.running, ...this.checks.values()]);
  }
}
