import {
  IndexQueryError,
  type IndexContribution,
  type NormalizedIndexQuery,
} from "document-model";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import type { InstalledIndex } from "../catalog.js";
import { activeExtensionOwner } from "../extension-replacement.js";
import type { IndexInput } from "../schema.js";
import { checkSignal, unavailable } from "./contract.js";
import { ProviderDelivery } from "./delivery.js";
import { ProviderOutbox, type ProjectedEntry } from "./outbox.js";
import { ProviderPolicy } from "./policy.js";
import type { IndexProviderOrigin, ProviderResource } from "./schema.js";
import {
  ProviderServing,
  type ProviderRequestGuard,
  type RankedHits,
} from "./serving.js";
import type { IndexProviderOperator, IndexProviderOptions } from "./types.js";

interface Runtime {
  readonly origin: IndexProviderOrigin;
  readonly outbox: ProviderOutbox;
  readonly delivery: ProviderDelivery;
  readonly serving: ProviderServing;
}

export interface IndexProviderStatus {
  readonly active: boolean;
  readonly withdrawalComplete: boolean;
  readonly pending: number;
  readonly applied: number;
  readonly deleting: number;
  readonly oldestPendingMs: number;
}

export class IndexProviderHost {
  private readonly policy: ProviderPolicy;
  private readonly listeners = new Set<(documentId?: string) => void>();
  private readonly controller = new AbortController();
  private runtime?: Runtime;
  private running?: Promise<boolean>;
  private sequence = Promise.resolve();
  private retryTimer?: ReturnType<typeof setTimeout>;
  private requested = false;
  private recovery = false;
  private nextReconciliation = 0;

  constructor(
    private readonly database: Kysely<Database>,
    private readonly tenant: string,
    options: IndexProviderOptions,
    private readonly installed?: (identity: string, binding: string) => boolean,
  ) {
    this.policy = new ProviderPolicy(database, tenant, options);
  }

  async start() {
    if (this.controller.signal.aborted) unavailable();
    if (this.runtime) return;
    const origin = await this.database
      .selectFrom("IndexBarrierOrigin")
      .select(["tenant", "store", "incarnation"])
      .where("tenant", "=", this.tenant)
      .executeTakeFirst();
    if (!origin) unavailable();
    await this.policy.start(origin);
    const outbox = new ProviderOutbox(
      this.database,
      origin,
      this.policy,
      (id) => this.invalidate(id),
      this.installed,
    );
    const delivery = new ProviderDelivery(outbox);
    const serving = new ProviderServing(delivery, () => this.wake(true));
    this.runtime = { origin, outbox, delivery, serving };
    await this.reconcile();
  }

  onInvalidate(listener: (documentId?: string) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async enqueue(
    trx: Transaction<Database>,
    plan: InstalledIndex,
    input: IndexInput,
    entries: readonly ProjectedEntry[],
  ) {
    await this.current().outbox.enqueue(trx, plan, input, entries);
  }

  async admit(plan: InstalledIndex, query: NormalizedIndexQuery) {
    await this.policy.request(this.current().origin, plan, query, "admit");
  }

  async assertAvailable(documentIds: readonly string[]) {
    const { origin } = this.current();
    const blocked = await this.policy.options.inventory.quarantined(
      origin,
      documentIds,
    );
    if (blocked.size) unavailable();
  }

  async choices(plan: InstalledIndex) {
    return (await this.disclosures(plan)).map((choice) => choice.name);
  }

  async disclosures(plan: InstalledIndex) {
    return this.policy.disclosures(this.current().origin, plan);
  }

  async evaluate(
    plan: InstalledIndex,
    generation: string,
    rows: Readonly<Record<string, readonly IndexContribution[]>>,
    query: NormalizedIndexQuery,
    signal: AbortSignal,
    guard?: ProviderRequestGuard,
  ): Promise<RankedHits> {
    const abort = AbortSignal.any([signal, this.controller.signal]);
    checkSignal(abort);
    await this.requireServing(plan, generation);
    const ids =
      plan.handle.scope === "local"
        ? []
        : Object.values(rows).flatMap((source) =>
            source.map((row) => row.documentId),
          );
    await this.assertAvailable(ids);
    const result = await this.current().serving.evaluate(
      plan,
      generation,
      rows,
      query,
      abort,
      guard,
    );
    await this.assertAvailable(ids);
    await this.requireServing(plan, generation);
    checkSignal(abort);
    return result;
  }

  async coversReplacement(
    prior: ProviderResource | undefined,
    next: ProviderResource | undefined,
  ) {
    if (!this.runtime || this.controller.signal.aborted) return false;
    const valid = await this.runtime.delivery
      .coversReplacement(prior, next, this.controller.signal)
      .catch(() => false);
    if (!valid) this.scheduleRetry();
    return valid && !this.controller.signal.aborted;
  }

  async withdraw(actor: IndexProviderOperator, id: string) {
    const rule = await this.policy.operation(actor, "withdraw", id);
    const { origin, outbox } = this.current();
    await this.policy.withdraw(origin, rule);
    if (rule.grant.operation === "index")
      await outbox.withdrawApproval(rule.approval);
    else this.invalidate();
    this.wake(true);
  }

  async status(
    actor: IndexProviderOperator,
    id: string,
  ): Promise<IndexProviderStatus> {
    const rule = await this.policy.operation(actor, "status", id);
    const { origin, delivery } = this.current();
    const rows = await this.database
      .selectFrom("IndexProviderOutbox")
      .select(({ fn }) => [
        "status",
        fn.countAll().as("count"),
        fn.min("queuedAt").as("oldest"),
      ])
      .where("tenant", "=", this.tenant)
      .where("approval", "=", rule.approval)
      .groupBy("status")
      .execute();
    const counts = { pending: 0, applied: 0, deleting: 0 };
    let oldestPendingMs = 0;
    for (const row of rows) {
      counts[row.status] = Number(row.count);
      if (row.status !== "applied")
        oldestPendingMs = Math.max(
          oldestPendingMs,
          Date.now() - row.oldest.getTime(),
        );
    }
    const active = await this.policy.live(origin, rule);
    const withdrawalComplete =
      !active &&
      !rows.length &&
      (await delivery
        .withdrawn(rule.approval, this.controller.signal)
        .catch(() => {
          this.wake(true);
          return false;
        }));
    this.policy.requireStatus(actor, rule);
    return {
      ...counts,
      active,
      withdrawalComplete,
      oldestPendingMs,
    };
  }

  retry(actor: IndexProviderOperator, id: string) {
    return this.serialize(async () => {
      const { delivery } = this.current();
      const rule = await this.policy.operation(actor, "retry", id);
      if (rule.grant.operation !== "index")
        throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
      return delivery.run(true, this.controller.signal, rule);
    });
  }

  async preparePurge(documentId: string, purgeId: string) {
    const { origin, outbox } = this.current();
    const { inventory } = this.policy.options;
    const existing = await inventory.purge(origin, documentId);
    if (existing && existing.purge !== purgeId) unavailable();
    if (existing?.confirmed) return;
    if (!existing) await inventory.preparePurge(origin, documentId, purgeId);
    await outbox.withdrawDocument(documentId);
    if (!existing) this.wake(true);
  }

  async confirmPurge(documentId: string, purgeId: string) {
    const tombstone = await this.database
      .selectFrom("document_purges")
      .select("requestId")
      .where("documentId", "=", documentId)
      .executeTakeFirst();
    if (!tombstone || tombstone.requestId !== purgeId) unavailable();
    const { inventory } = this.policy.options;
    const { origin } = this.current();
    const existing = await inventory.purge(origin, documentId);
    if (existing?.confirmed && existing.purge === purgeId) return;
    await inventory.confirmPurge(origin, documentId, purgeId);
    this.wake(true);
  }

  async erasureComplete(documentId: string) {
    const { delivery } = this.current();
    const tombstone = await this.database
      .selectFrom("document_purges")
      .select("requestId")
      .where("documentId", "=", documentId)
      .executeTakeFirst();
    if (!tombstone) return false;
    const pending = await this.database
      .selectFrom("IndexProviderOutbox")
      .select("resource")
      .where("tenant", "=", this.tenant)
      .where("documentId", "=", documentId)
      .limit(1)
      .executeTakeFirst();
    if (pending) return false;
    try {
      return await delivery.erased(
        documentId,
        tombstone.requestId,
        this.controller.signal,
      );
    } catch {
      this.wake(true);
      return false;
    }
  }

  wake(reconcile = false) {
    if (!this.runtime || this.controller.signal.aborted) return;
    this.recovery ||= reconcile || Date.now() >= this.nextReconciliation;
    if (this.running) {
      this.requested = true;
      return;
    }
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.dispatch().catch(() => this.scheduleRetry());
    }, 0);
    if (typeof this.retryTimer === "object") this.retryTimer.unref();
  }

  async dispatch(signal?: AbortSignal) {
    if (signal?.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
    const { delivery } = this.current();
    if (this.running) {
      if (!signal || this.recovery) this.requested = true;
      if (!signal) return this.running;
      const { promise, reject } = Promise.withResolvers<never>();
      const abort = () => reject(new IndexQueryError("INDEX_TIMEOUT"));
      signal.addEventListener("abort", abort, { once: true });
      return Promise.race([this.running, promise]).finally(() =>
        signal.removeEventListener("abort", abort),
      );
    }
    const abort = signal
      ? AbortSignal.any([this.controller.signal, signal])
      : this.controller.signal;
    this.running = this.serialize(() => this.run(delivery, abort)).finally(
      () => {
        this.running = undefined;
        if (this.requested) this.wake();
      },
    );
    return this.running;
  }

  async reconcile(signal?: AbortSignal) {
    this.recovery = true;
    return this.dispatch(signal);
  }

  async shutdown() {
    this.controller.abort();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.listeners.clear();
    await this.sequence;
    this.runtime = undefined;
  }

  private current() {
    if (!this.runtime || this.controller.signal.aborted) unavailable();
    return this.runtime;
  }

  private async requireServing(plan: InstalledIndex, generation: string) {
    const owner = await activeExtensionOwner(
      this.database,
      plan,
      generation,
    ).executeTakeFirst();
    if (!owner) unavailable();
  }

  private invalidate(documentId?: string) {
    for (const listener of this.listeners) listener(documentId);
  }

  private serialize(work: () => Promise<boolean>) {
    const next = this.sequence.then(work);
    this.sequence = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async run(delivery: ProviderDelivery, signal: AbortSignal) {
    let complete: boolean;
    do {
      if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
      this.requested = false;
      const recovery = this.recovery;
      this.recovery = false;
      complete = await delivery.run(recovery, signal);
      if (recovery) this.nextReconciliation = Date.now() + 60000;
    } while (this.hasWork(signal));
    if (!complete) this.scheduleRetry();
    return complete;
  }

  private hasWork(signal: AbortSignal) {
    return this.requested && !signal.aborted;
  }

  private scheduleRetry() {
    if (this.controller.signal.aborted || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.wake(true);
    }, 5000);
    if (typeof this.retryTimer === "object") this.retryTimer.unref();
  }
}
