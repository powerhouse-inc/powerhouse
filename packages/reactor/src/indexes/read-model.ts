import {
  isPurgeMarker,
  type AuthSubject,
} from "@powerhousedao/shared/document-model";
import {
  catalogRestrictions,
  IndexRestrictionsChanged,
  type IndexRestrictionSet,
} from "./restrictions.js";
import { FreshReads } from "./reads.js";
import { scheduleMaintenance } from "./deadline.js";
import { isRecord } from "./records.js";
import { advanceIndexRetry } from "./admin-retry.js";
import { acceptIndexSelectorRevisions } from "./selector-revisions.js";
import { IndexSelectorHost } from "document-model/index-selector-host";
import {
  isIndexStoreCurrent,
  guardLocalEpoch,
  getIndexAdmission,
} from "./recovery/fence.js";
import { checkIndexProtocol, writerProtocol } from "./writer.js";
import { erasureConfirmed } from "./erasure-intent.js";
import { IndexRetention } from "./retention.js";
import { IndexCleanup } from "./cleanup.js";
import { advanceIndexCandidates } from "./materialized/index.js";
import { IndexProviderHost } from "./providers/index.js";
import { recordStorageWithdrawal } from "./withdrawal.js";
import { invalidatePlanPositions, invalidatePositions } from "./cursors.js";
import { canonicalIndexJson } from "document-model";
import {
  IndexQueryError,
  indexId,
  type IndexHandle,
  type IndexId,
  type ModelIndexError,
} from "document-model";
import { sql, type Kysely } from "kysely";
import type { Database } from "../core/types.js";
import type { IEventBus } from "../events/interfaces.js";
import {
  ReactorEventTypes,
  type JobReadReadyEvent,
  type Unsubscribe,
} from "../events/types.js";
import type { IProtocolGate } from "../protocol/gate.js";
import type { DocumentModelRegistry } from "../registry/implementation.js";
import type { IDocumentView } from "../storage/interfaces.js";
import {
  compileCatalog,
  processingPermitted,
  type IndexHostPolicy,
  type InstalledIndex,
} from "./catalog.js";
import { IndexDeployments } from "./deployment.js";
import { activate, canCloseComparison, scanBatch } from "./generations.js";
import { inspectGeneration } from "./inventory.js";
import { compareGenerationBatch } from "./comparison.js";
import { yieldWhenDue } from "../shared/utils.js";
import { projectBatch, SelectorTemporarilyUnavailable } from "./projection.js";
import type { IndexGeneration } from "./schema.js";

const stores = new WeakMap<IDocumentView, ModelIndexReadModel>();
export function modelIndexStore(view: IDocumentView) {
  return stores.get(view);
}

export class ModelIndexReadModel {
  private acceptedRestrictions?: IndexRestrictionSet;
  private readonly deployments: IndexDeployments;
  private readonly servingReads = new FreshReads<IndexGeneration[]>();
  private readonly releaseReads = new FreshReads<{ snapshot: string }>();
  readonly retention = new IndexRetention(this);
  private readonly cleanup = new IndexCleanup(this);
  private catalog: ReadonlyMap<string, InstalledIndex> = new Map();
  private started = false;
  private closed = false;
  private closing?: Promise<void>;
  private readonly shutdownErrors: unknown[] = [];
  private running?: Promise<void>;
  private notifying?: Promise<void>;
  private changeEpoch = 0;
  private requested = false;
  private dirty = true;
  private refreshing?: Promise<void>;
  private readonly revoked = new Map<string, InstalledIndex>();
  private readonly stop = new AbortController();
  private readonly listeners = new Set<() => void>();
  private readonly subscriptions: Unsubscribe[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private retryMs = 100;
  private selectorRetryAt = 0;
  private readonly deferredSelectors = new Set<string>();
  readonly providers?: IndexProviderHost;
  readonly selectors: IndexSelectorHost;

  constructor(
    readonly database: Kysely<Database>,
    readonly registry: DocumentModelRegistry,
    readonly policy: IndexHostPolicy,
    private readonly gate: IProtocolGate,
    private readonly reportConflict?: (error: ModelIndexError) => void,
  ) {
    this.deployments = new IndexDeployments(database);
    this.selectors = new IndexSelectorHost(
      policy.selectors,
      policy.selectorWorker,
    );
    if (policy.providers)
      this.providers = new IndexProviderHost(
        database,
        policy.tenant,
        policy.providers,
        (identity, binding) => {
          const plan = this.catalog.get(identity);
          return !!plan && plan.binding === binding && this.current(plan);
        },
      );
  }

  async start(view: IDocumentView, events: IEventBus) {
    this.subscriptions.push(
      this.registry.onCatalogChanged(() => {
        this.changeEpoch++;
        this.dirty = true;
        if (stores.get(view) === this) this.wake();
      }),
    );
    const local = getIndexAdmission(this.database)?.local;
    if (local) {
      const signOut = () => {
        this.changeEpoch++;
        if (this.timer) clearTimeout(this.timer);
        invalidatePositions(this);
        this.notify();
      };
      local.signal.addEventListener("abort", signOut, { once: true });
      this.subscriptions.push(() =>
        local.signal.removeEventListener("abort", signOut),
      );
      await this.checkSession();
    }
    await checkIndexProtocol(this.database);
    await this.refresh();
    if (local) await this.checkSession();
    if (this.policy.onChange) {
      this.subscriptions.push(
        this.policy.onChange(async () => {
          if (!this.sessionCurrent()) return;
          this.changeEpoch++;
          this.dirty = true;
          if (local)
            for (const plan of this.catalog.values()) {
              if (!local.ready(plan.handle))
                invalidatePlanPositions(this, plan.binding);
            }
          this.observeGrants();
          this.wake();
          await this.refresh();
          await this.confirmWithdrawals();
        }),
      );
    }
    if (this.providers) {
      this.subscriptions.push(
        this.providers.onInvalidate((id) => invalidatePositions(this, id)),
      );
      await this.providers.start();
    }
    this.cleanup.start();
    this.started = true;
    stores.set(view, this);
    this.subscriptions.push(() => {
      if (stores.get(view) === this) stores.delete(view);
    });
    this.subscriptions.push(
      events.subscribe<JobReadReadyEvent>(
        ReactorEventTypes.JOB_READ_READY,
        (_, event) => {
          const purge = event.operations.some(({ operation }) =>
            isPurgeMarker(operation),
          );
          this.requestWork(purge ? "immediate" : "scheduled");
        },
      ),
      events.subscribe(ReactorEventTypes.READMODEL_BATCH_COMPLETED, () =>
        this.requestWork("scheduled"),
      ),
    );
    if (this.dirty || this.needsHeartbeat()) this.wake();
  }

  get shutdownSignal() {
    return this.stop.signal;
  }

  get sessionSignal() {
    return getIndexAdmission(this.database)?.local?.signal;
  }

  sessionCurrent(subject?: AuthSubject) {
    const admission = getIndexAdmission(this.database);
    if (!admission?.local) return !this.policy.local;
    return admission.isCurrent() && (!subject || admission.local.owns(subject));
  }

  async checkSession() {
    await guardLocalEpoch(this.database, this.database);
  }

  requireReady(plan: InstalledIndex) {
    const local = getIndexAdmission(this.database)?.local;
    if (local && !local.ready(plan.handle)) {
      invalidatePlanPositions(this, plan.binding);
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    }
  }

  erasureConfirmed(documentId: string) {
    return erasureConfirmed(this.database, documentId);
  }

  erasureComplete(documentId: string) {
    return this.cleanup.complete(documentId);
  }

  private async activateCatalog() {
    for (;;) {
      if (this.closed) throw new IndexQueryError("INDEX_UNAVAILABLE");
      const epoch = this.changeEpoch;
      const programs = this.registry
        .getIndexPackages()
        .flatMap((p) => p.indexSelectorPrograms ?? []);
      await this.selectors.start(programs, this.stop.signal);
      if (this.selectors.needsProbe) this.retrySelectors();
      if (epoch !== this.changeEpoch) continue;
      const restrictions = this.restrictions();
      let next = this.compile(this.selectors, restrictions);
      if (this.selectors.available) {
        const conflicts = await acceptIndexSelectorRevisions(
          this.database,
          this.policy.tenant,
          programs,
          this.started || this.policy.selectorRevisionConflict === "isolate",
        );
        if (epoch !== this.changeEpoch) continue;
        if (conflicts.size) {
          next = this.compile(
            this.selectors,
            restrictions,
            new Set(conflicts.keys()),
          );
          for (const [digest, issue] of conflicts) {
            this.registry.recordSelectorRefusal(digest);
            this.reportConflict?.(issue);
          }
        }
        for (const { artifactDigest } of programs) {
          if (!conflicts.has(artifactDigest))
            this.registry.recordSelectorApproval(artifactDigest);
        }
      }
      if (epoch === this.changeEpoch) return { epoch, next, restrictions };
    }
  }

  private restrictions() {
    return catalogRestrictions(
      this.policy,
      this.registry.getIndexPackages(),
      this.acceptedRestrictions,
    );
  }

  // Pending reads need the new identities and policy, but cannot bind a
  // replacement program against the previous executor's approvals.
  private compile(
    host: IndexSelectorHost | "staging" = "staging",
    restrictions = this.restrictions(),
    refusedArtifacts?: ReadonlySet<string>,
  ) {
    return compileCatalog(
      this.registry.getAllModules(),
      this.registry.getIndexPackages(),
      this.policy,
      host,
      getIndexAdmission(this.database)?.incarnation,
      restrictions.rules,
      getIndexAdmission(this.database)?.local?.epoch,
      // A refusal callback can read while the deployment is still reconciling.
      // Only undecided selectors should report activation during that window.
      host === "staging" ? this.registry.selectorRefusals : refusedArtifacts,
    );
  }
  installed(): readonly InstalledIndex[] {
    if (this.closed || !this.sessionCurrent()) return [];
    return [...(this.dirty ? this.compile() : this.catalog).values()];
  }
  resolve(id: IndexId): InstalledIndex {
    const plan = (this.dirty ? this.compile() : this.catalog).get(
      canonicalIndexJson(id),
    );
    if (this.closed || !plan || !this.sessionCurrent())
      throw new IndexQueryError("INDEX_DENIED");
    return plan;
  }
  identify(handle: IndexHandle): InstalledIndex {
    if (!isRecord(handle)) throw new IndexQueryError("INDEX_DENIED");
    if (handle.source === "package" && handle.packageName === undefined) {
      const options = this.installed().filter(
        (p) => p.handle.source === "package" && p.handle.name === handle.name,
      );
      if (options.length !== 1) throw new IndexQueryError("INDEX_DENIED");
      return options[0];
    }
    try {
      return this.resolve(indexId(handle));
    } catch {
      throw new IndexQueryError("INDEX_DENIED");
    }
  }

  private lostAccess(plan: InstalledIndex) {
    return (
      !processingPermitted(this.policy, plan.handle, plan.parents) ||
      (plan.handle.scope === "local" && this.policy.local?.isCurrent() !== true)
    );
  }

  private observeGrants() {
    for (const plan of this.catalog.values()) {
      if (plan.policyRevision !== this.policy.revision) this.dirty = true;
      if (plan.blocked === "ACCESS" || plan.blocked === "LOCAL") continue;
      if (!this.lostAccess(plan) || this.revoked.has(plan.binding)) continue;
      this.revoked.set(plan.binding, plan);
      invalidatePlanPositions(this, plan.binding);
      this.changeEpoch++;
      this.dirty = true;
    }
  }

  current(plan: InstalledIndex) {
    if (
      this.closed ||
      this.dirty ||
      !isIndexStoreCurrent(this.database) ||
      plan.blocked ||
      !this.deployments.accepted(plan.binding)
    )
      return false;
    const installed = this.catalog.get(plan.identity);
    if (!installed || installed.binding !== plan.binding || installed.blocked)
      return false;
    if (plan.policyRevision === this.policy.revision && !this.lostAccess(plan))
      return true;
    this.observeGrants();
    queueMicrotask(() => this.wake());
    return false;
  }

  private async refresh() {
    while (this.dirty) {
      if (!this.refreshing) {
        this.refreshing = this.reconcile().finally(() => {
          this.refreshing = undefined;
        });
      }
      await this.refreshing;
    }
  }

  get catalogVersion() {
    return this.changeEpoch;
  }

  private catalogSuperseded(epoch: number) {
    return epoch !== this.changeEpoch || this.closed;
  }

  private async reconcile() {
    const { epoch, next, restrictions } = await this.activateCatalog();
    if (this.catalogSuperseded(epoch)) return;
    const revoked = [...this.revoked.values()];
    let records;
    try {
      records = await this.deployments.reconcile(
        next.values(),
        revoked,
        !!this.policy.storageJournal ||
          this.policy.recovery?.mode === "protected",
        restrictions,
      );
    } catch (error) {
      if (!(error instanceof IndexRestrictionsChanged)) throw error;
      this.acceptedRestrictions = error.accepted;
      return;
    }
    this.acceptedRestrictions = restrictions;
    for (const record of records)
      for (const binding of record.bindings)
        invalidatePlanPositions(this, binding);
    for (const item of revoked) this.revoked.delete(item.binding);
    if (this.catalogSuperseded(epoch)) return;
    for (const previous of this.catalog.values()) {
      if (next.get(previous.identity)?.binding !== previous.binding)
        invalidatePlanPositions(this, previous.binding);
    }
    this.catalog = next;
    this.dirty = false;
    this.cleanup.wake();
  }

  private async confirmWithdrawals() {
    const pending = await this.database
      .selectFrom("IndexWithdrawal")
      .selectAll()
      .where("tenant", "=", this.policy.tenant)
      .where("recordedAt", "is", null)
      .execute();
    for (const record of pending)
      await recordStorageWithdrawal(
        this.database,
        this.policy,
        record,
        this.stop.signal,
      );
  }

  async generations(plan: InstalledIndex): Promise<readonly IndexGeneration[]> {
    return this.database
      .selectFrom("IndexCatalog")
      .selectAll()
      .where("binding", "=", plan.binding)
      .where("status", "in", ["active", "building"])
      .orderBy("status")
      .execute();
  }

  releaseSnapshot(signal: AbortSignal) {
    return this.releaseReads.read(
      "access",
      () =>
        this.database
          .selectNoFrom(sql<string>`pg_current_snapshot()::text`.as("snapshot"))
          .executeTakeFirstOrThrow(),
      signal,
    );
  }

  async serving(
    plan: InstalledIndex,
    signal?: AbortSignal,
  ): Promise<IndexGeneration> {
    // A hot reload can supersede the lookup even when this plan stays installed.
    // Retry against the reconciled catalog once, then let the caller back off.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.dirty) await this.refresh();
      if (this.dirty) continue;
      const epoch = this.changeEpoch;
      if (!this.current(plan)) throw new IndexQueryError("INDEX_UNAVAILABLE");
      const rows = await this.servingReads.read(
        JSON.stringify([epoch, plan.binding]),
        () => this.servingGenerations(plan),
        signal,
      );
      if (this.changeEpoch !== epoch) continue;
      if (!this.current(plan)) throw new IndexQueryError("INDEX_UNAVAILABLE");
      const generation = rows.find((row) => row.status === "active");
      if (!generation)
        throw new IndexQueryError(
          rows.length ? "INDEX_BUILDING" : "INDEX_UNAVAILABLE",
        );
      return generation;
    }
    throw new IndexQueryError("INDEX_BUILDING");
  }

  private servingGenerations(plan: InstalledIndex) {
    return this.database
      .selectFrom("IndexCatalog")
      .selectAll()
      .where("binding", "=", plan.binding)
      .where("status", "in", ["active", "building"])
      .where((eb) => eb.exists(this.deployments.valid(plan.binding)))
      .where((eb) =>
        eb.exists(
          this.database
            .selectFrom("IndexWriterProtocol")
            .select("minimum")
            .where("enabled", "=", true)
            .where("minimum", "=", writerProtocol),
        ),
      )
      .execute();
  }

  private retrySelectors() {
    // The next heartbeat must be able to retry even when no documents change.
    this.selectorRetryAt ||= performance.now() + 1000;
  }

  private async advancePlan(
    plan: InstalledIndex,
    checkpoint: ReturnType<typeof yieldWhenDue>,
  ) {
    const candidates = await this.generations(plan);
    if (!candidates.length) {
      await this.deployments.reconcile(this.catalog.values());
      this.requested = true;
      return;
    }
    for (const row of candidates) {
      if (!this.current(plan)) break;
      if (
        row.status === "building" &&
        (await scanBatch(this.database, plan, row))
      ) {
        this.requested = true;
        continue;
      }
      if (row.status === "building" && !row.replaces && row.scanAfter === "") {
        if (
          await activate(this.database, plan, row.generation, () =>
            this.current(plan),
          )
        )
          this.notify();
      }
      if (
        await inspectGeneration(this.database, plan, row, () =>
          this.current(plan),
        )
      )
        this.requested = true;
      if (
        await advanceIndexRetry(this.database, plan, row.generation, () =>
          this.current(plan),
        )
      )
        this.requested = true;
      const count = await projectBatch(
        this.database,
        plan,
        row.generation,
        () => this.current(plan),
        { registry: this.registry, gate: this.gate },
        this.providers,
        checkpoint,
      );
      const progress = await advanceIndexCandidates(
        this.database,
        plan,
        row.generation,
        () => this.current(plan),
      );
      if (count || progress) this.requested = true;
      if (row.status === "building" && row.replaces && row.scanAfter === "") {
        const current = () => this.current(plan);
        if (
          await compareGenerationBatch(
            this.database,
            plan,
            row,
            current,
            this.providers,
            this.policy.history,
          )
        )
          this.requested = true;
        if (
          current() &&
          (await canCloseComparison(this.database, plan, row)) &&
          (await activate(this.database, plan, row.generation, current))
        ) {
          this.cleanup.wake();
          this.notify();
        }
      }
    }
  }

  private workPending() {
    return this.requested && !this.closed && this.sessionCurrent();
  }

  private async work() {
    while (this.workPending()) {
      this.requested = false;
      this.observeGrants();
      if (this.selectorRetryAt && performance.now() >= this.selectorRetryAt) {
        this.selectorRetryAt = 0;
        this.deferredSelectors.clear();
        if (this.selectors.needsProbe && !this.dirty) {
          await this.selectors.ensureAvailable(this.stop.signal);
          if (this.selectors.available) this.dirty = true;
          else this.retrySelectors();
        }
      }
      if (this.dirty) await this.refresh();
      await this.deployments.renew();
      const checkpoint = yieldWhenDue();
      for (const plan of this.catalog.values()) {
        await checkpoint();
        if (!this.current(plan)) continue;
        if (this.deferredSelectors.has(plan.binding)) continue;
        try {
          await this.advancePlan(plan, checkpoint);
        } catch (error) {
          if (!(error instanceof SelectorTemporarilyUnavailable)) throw error;
          this.deferredSelectors.add(plan.binding);
          this.retrySelectors();
        }
      }
      this.providers?.wake();
      if (this.workPending())
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  flush(): Promise<void> {
    if (this.closed || !this.sessionCurrent())
      return Promise.reject(new IndexQueryError("INDEX_UNAVAILABLE"));
    if (!this.dirty && !this.catalog.size) return Promise.resolve();
    this.requested = true;
    if (!this.running) {
      this.running = this.work().finally(() => {
        this.running = undefined;
        if (this.requested && !this.closed) this.wake();
      });
    }
    return this.running;
  }

  watch(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private needsHeartbeat() {
    return (
      this.catalog.size > 0 ||
      !!this.providers ||
      !!this.policy.history ||
      this.policy.recovery?.mode === "protected"
    );
  }
  wake(): void {
    this.requestWork("immediate");
  }

  private requestWork(cleanup: "immediate" | "scheduled") {
    if (this.closed || !this.sessionCurrent()) return;
    if (cleanup === "immediate") this.cleanup.wake();
    else this.cleanup.schedule();
    if (!this.dirty && !this.needsHeartbeat()) return;
    if (this.timer) clearTimeout(this.timer);
    const progress = this.flush();
    if (this.notifying === progress) {
      if (this.listeners.size) this.notify();
      return;
    }
    this.notifying = progress;
    void progress.then(
      () => {
        if (this.notifying !== progress || this.closed) return;
        this.notifying = undefined;
        this.retryMs = 100;
        this.notify();
        if (this.needsHeartbeat())
          this.schedule(
            this.selectorRetryAt
              ? Math.max(0, this.selectorRetryAt - performance.now())
              : 5000,
          );
      },
      () => {
        if (this.notifying !== progress || this.closed) return;
        this.notifying = undefined;
        this.notify();
        this.schedule(this.retryMs);
        this.retryMs = Math.min(30000, this.retryMs * 2);
      },
    );
  }
  private notify() {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        this.listeners.delete(listener);
      }
    }
  }

  private schedule(ms: number) {
    if (this.closed || !this.sessionCurrent()) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = scheduleMaintenance(() => this.wake(), ms);
  }

  private quiesce() {
    if (this.closed) return;
    this.closed = true;
    this.changeEpoch++;
    this.stop.abort();
    if (this.timer) clearTimeout(this.timer);
    for (const unsubscribe of this.subscriptions.splice(0)) {
      try {
        unsubscribe();
      } catch (error) {
        this.shutdownErrors.push(error);
      }
    }
    this.notify();
    this.listeners.clear();
  }

  shutdown() {
    this.quiesce();
    return (this.closing ??= this.drain());
  }

  private async drain() {
    const record = (error: unknown) => {
      this.shutdownErrors.push(error);
    };
    await Promise.all([
      this.retention.close().catch(record),
      this.providers?.shutdown().catch(record),
      this.cleanup.shutdown().catch(record),
      this.selectors.shutdown().catch(record),
    ]);
    await Promise.allSettled([this.running, this.refreshing]);
    await this.deployments.release().catch(record);
    if (this.shutdownErrors.length)
      throw new AggregateError(
        this.shutdownErrors,
        "Failed to shut down index maintenance.",
      );
  }
}
