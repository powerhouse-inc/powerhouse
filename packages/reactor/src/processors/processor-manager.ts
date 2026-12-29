import {
  isPurgeMarker,
  type OperationWithContext,
  type PHDocumentHeader,
} from "@powerhousedao/shared/document-model";
import type {
  IProcessorManager,
  ProcessorFactory,
  ProcessorRecord,
  ProcessorRerunOptions,
  TrackedProcessor,
} from "@powerhousedao/shared/processors";
import { CatchUpPriority } from "./catch-up-priority.js";
import {
  startReplayState,
  type ReplaySnapshotRow,
  type StatelessPass,
} from "./replay-state.js";
import type { ILogger } from "document-model";
import type { Kysely } from "kysely";
import type { IOperationIndex } from "../cache/operation-index-types.js";
import type { IWriteCache } from "../cache/write/interfaces.js";
import {
  BaseReadModel,
  unchunkedReadModelIndexingConfig,
} from "../read-models/base-read-model.js";
import {
  RELEASED_CURSOR_STATUS,
  type DocumentViewDatabase,
  type ProcessorCursorRow,
} from "../read-models/types.js";
import {
  lowerCursorsAboveHead,
  type CursorRowsDatabase,
} from "../read-models/cursor-rows.js";
import type { IConsistencyTracker } from "../shared/consistency-tracker.js";
import { findPurged } from "../storage/kysely/document-purges.js";
import {
  ProcessorStats,
  ProcessorTimingSettings,
  type ProcessorStatsIdentity,
} from "./processor-stats.js";
import {
  ProcessorQueue,
  purgeCandidates,
  type LiveCheck,
  type ProcessorCursorState,
  type ProcessorDeliveredOps,
  type ProcessorQueueStats,
} from "./processor-queue.js";
import {
  createMinimalDriveHeader,
  extractCreationHeader,
  extractDeletedDocumentId,
  extractDriveHeader,
  isDriveDeletion,
  matchesFilter,
  resolveProcessorNames,
  resolveProcessorSlots,
  withCurrentSlug,
} from "./utils.js";

// A drive header read in flight; a purge marker routed meanwhile flags it.
type HeaderRead = { purged: boolean; header?: Promise<PHDocumentHeader> };

// A factory run in progress; batches routed meanwhile are left to backfill.
type PendingSlot = {
  factoryId: string;
  driveId: string;
  // Highest ordinal routed before the slot existed.
  reservedAt: number;
  lowestRoutedOrdinal: number | undefined;
  // Resolves once the factory call is bound or its records discarded.
  settled: Promise<void> | undefined;
};

type Bound = { tracked: TrackedProcessor; queue: ProcessorQueue };

type FactoryRun = () => Promise<void>;

/** What a cursor row write needs of its processor. */
type CursorOwner = Pick<
  TrackedProcessor,
  "processorId" | "factoryId" | "driveId" | "processorIndex" | "lastOrdinal"
>;

/** Drives a batch deletes, each with its first deletion in the batch. */
type DriveDeletions = ReadonlyMap<string, OperationWithContext>;

const DRIVE_STREAM_PAGE = 500;
/** Drive header reads the manager runs at once, as after a restart. */
export const HEADER_READ_CONCURRENCY = 8;
// How long shutdown waits for processors to finish and disconnect.
const SHUTDOWN_GRACE_MS = 5_000;

export type ProcessorManagerOptions = {
  // Key cursors by array position (default). Off derives stable keys from
  // record id, namespace or class name, so reordering factories is safe.
  legacyProcessorIds?: boolean;
  /**
   * Paces every processor's backfills: slots, page size and pause. Defaults
   * to a dynamic priority with no load source, which holds level 4.
   */
  catchUpPriority?: CatchUpPriority;
  /** What every queue records about its time; defaults to off. */
  processorTiming?: ProcessorTimingSettings;
};

// Routing tables are only read or written synchronously; everything that
// touches a processor runs on that processor's queue.
export class ProcessorManager
  extends BaseReadModel
  implements IProcessorManager
{
  private factoryRegistry: Map<string, ProcessorFactory> = new Map();
  private processorsByDrive: Map<string, Bound[]> = new Map();
  private pendingSlots: Set<PendingSlot> = new Set();
  private knownDrives: Map<string, string> = new Map();
  private highestRoutedOrdinal = 0;
  private cursorCache: Map<string, ProcessorCursorRow> = new Map();
  // lastOrdinal each processor's row holds, as this process last read or wrote it.
  private persistedOrdinals: Map<string, number> = new Map();
  private advancing: Promise<void> = Promise.resolve();
  // Serializes every cursor row write per processor id.
  private cursorWrites: Map<string, Promise<void>> = new Map();
  // Removed processors per factory id, until each has disconnected.
  private draining: Map<string, Promise<void>> = new Map();
  // Deleted drives some cursor row still owes the deletion, with that deletion.
  private deletedDrives: Map<string, OperationWithContext> = new Map();
  // factoryId:driveId pairs whose deletion is being delivered, until it settles.
  private erasing: Map<string, Promise<void>> = new Map();
  // Creation headers of known and owed drives; a purge drops a drive's.
  private driveHeaders: Map<string, PHDocumentHeader> = new Map();
  private headerReads: Map<string, HeaderRead> = new Map();
  private headerSlots = HEADER_READ_CONCURRENCY;
  private headerWaiters: (() => void)[] = [];
  private stopped = false;
  // Rows whose drive's deletion threw, kept visible to getAll() with a retry.
  private owedFailures: Map<string, TrackedProcessor> = new Map();
  private logger: ILogger;
  private driveContainerTypes: ReadonlySet<string>;
  private legacyProcessorIds: boolean;
  private catchUpPriority: CatchUpPriority;
  private processorTiming: ProcessorTimingSettings;
  // Outlives a re-registration, so a reload's cost adds up; dropped with the row.
  private stats: Map<string, ProcessorStats> = new Map();
  private readonly delivered: ProcessorDeliveredOps = { live: 0, replay: 0 };

  constructor(
    db: Kysely<DocumentViewDatabase>,
    operationIndex: IOperationIndex,
    writeCache: IWriteCache,
    consistencyTracker: IConsistencyTracker,
    logger: ILogger,
    driveContainerTypes: ReadonlySet<string>,
    options: ProcessorManagerOptions = {},
  ) {
    super(db, operationIndex, writeCache, consistencyTracker, {
      readModelId: "processor-manager",
      rebuildStateOnInit: true,
      indexing: unchunkedReadModelIndexingConfig,
      // A lock held across processor delivery would block purges behind it.
      purgeFence: "none",
    });
    this.logger = logger;
    this.driveContainerTypes = driveContainerTypes;
    this.legacyProcessorIds = options.legacyProcessorIds ?? true;
    this.catchUpPriority = options.catchUpPriority ?? new CatchUpPriority();
    this.processorTiming =
      options.processorTiming ?? new ProcessorTimingSettings();
  }

  override async init(): Promise<void> {
    // Before the rows load, so no processor starts above a lost index tail.
    await lowerCursorsAboveHead(
      this.db as unknown as Kysely<CursorRowsDatabase>,
      (cursor) => cursor.kind === "processor",
      this.logger,
    );
    await this.loadAllCursors();
    await super.init();
    await this.discoverExistingDrives();
    await this.discoverDeletedDrives();
    // Not awaited: a hung processor must not hold the reactor's start.
    for (const [identifier, factory] of this.factoryRegistry) {
      this.eraseOwed(identifier, factory);
    }
  }

  protected override async commitOperations(
    items: OperationWithContext[],
  ): Promise<void> {
    const { runs, reserved } = this.detectNewDrives(items);
    const deletions = this.findDriveDeletions(items);
    const deliveries = this.enqueueRouted(items, reserved, deletions);
    this.detectDeletedDrives(items);
    this.forgetPurgedHeaders(items);

    await Promise.all([...runs.map((run) => run()), ...deliveries]);
  }

  async registerFactory(
    identifier: string,
    factory: ProcessorFactory,
  ): Promise<void> {
    if (this.stopped) return;
    const removals = this.removeFactory(identifier);
    this.factoryRegistry.set(identifier, factory);
    const previous = this.draining.get(identifier);

    // A late registration has no creation batch to anchor to: "current"
    // means from here on.
    const creationOrdinal = this.highWater() + 1;
    const runs: FactoryRun[] = [];
    for (const [driveId, documentType] of this.knownDrives) {
      runs.push(
        this.reserveSlot(
          identifier,
          factory,
          driveId,
          this.headerOf(driveId, documentType),
          creationOrdinal,
          undefined,
          false,
          previous,
        ).run,
      );
    }

    // Not awaited, like a live deletion; nor does a later registration wait.
    this.eraseOwed(identifier, factory, previous);
    await Promise.all([...removals, ...runs.map((run) => run())]);
  }

  async unregisterFactory(identifier: string): Promise<void> {
    await Promise.all(this.removeFactory(identifier));
  }

  /** Closes every processor queue; the reactor's kill() calls it. */
  async shutdown(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.pendingSlots.clear();
    this.owedFailures.clear();
    const closing = [...this.allBound()].map(({ queue }) => queue.close());
    this.processorsByDrive.clear();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const grace = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), SHUTDOWN_GRACE_MS);
      (timer as { unref?: () => void }).unref?.();
    });
    const closed = await Promise.race([
      Promise.all(closing).then(() => true),
      grace,
    ]);
    clearTimeout(timer);
    if (!closed) {
      this.logger.warn(
        "Processors still busy @Ms ms into shutdown; not waiting for them",
        SHUTDOWN_GRACE_MS,
      );
    }
  }

  async rerun(
    processorId: string,
    options: ProcessorRerunOptions,
  ): Promise<void> {
    const target = this.findBound(processorId);
    if (!target) {
      throw new Error(
        `Cannot rerun processor ${JSON.stringify(processorId)}: it is not running`,
      );
    }
    if (!options.clear) {
      const { floor, lastOrdinal } = target.tracked;
      if (options.fromOrdinal < floor || options.fromOrdinal > lastOrdinal) {
        throw new Error(
          `Processor ${JSON.stringify(processorId)} can replay from ordinal ${floor} to ${lastOrdinal}, not ${options.fromOrdinal}`,
        );
      }
      return target.queue.rewind(options.fromOrdinal, () => Promise.resolve());
    }
    const members = this.clearGroupOf(target.tracked);
    const unclearable = members.find(
      (member) => typeof member.tracked.record.processor.clear !== "function",
    );
    if (unclearable) {
      throw new Error(
        `Cannot clear processor ${JSON.stringify(unclearable.tracked.processorId)}: it has no clear()`,
      );
    }
    return this.clearAndReplay(members);
  }

  get(processorId: string): TrackedProcessor | undefined {
    for (const tracked of this.allTrackedProcessors()) {
      if (tracked.processorId === processorId) return tracked;
    }
    return undefined;
  }

  getAll(): TrackedProcessor[] {
    return Array.from(this.allTrackedProcessors());
  }

  /** Synchronous: reserves a slot per registered factory for each new drive. */
  protected detectNewDrives(items: OperationWithContext[]): {
    runs: FactoryRun[];
    reserved: Set<PendingSlot>;
  } {
    const runs: FactoryRun[] = [];
    const reserved = new Set<PendingSlot>();

    for (const op of items) {
      if (!this.isDriveCreation(op)) continue;

      const driveId = op.context.documentId;
      if (this.knownDrives.has(driveId)) continue;
      this.knownDrives.set(driveId, op.context.documentType);

      const driveHeader = extractDriveHeader(op);
      if (!driveHeader) continue;
      this.driveHeaders.set(driveId, driveHeader);

      for (const [identifier, factory] of this.factoryRegistry) {
        const { slot, run } = this.reserveSlot(
          identifier,
          factory,
          driveId,
          driveHeader,
          op.context.ordinal,
          items,
          true,
        );
        reserved.add(slot);
        runs.push(run);
      }
    }

    return { runs, reserved };
  }

  /** Synchronous: drops a deleted drive's processors; their rows stay owed. */
  protected detectDeletedDrives(items: OperationWithContext[]): void {
    for (const op of items) {
      if (!isDriveDeletion(op)) continue;

      const driveId = extractDeletedDocumentId(op);
      if (!driveId || !this.knownDrives.has(driveId)) continue;
      this.knownDrives.delete(driveId);
      // Rows without a live processor are paid when their factory next runs.
      this.deletedDrives.set(driveId, op);

      for (const slot of this.pendingSlots) {
        if (slot.driveId === driveId) this.pendingSlots.delete(slot);
      }

      for (const { queue } of this.processorsByDrive.get(driveId) ?? []) {
        // Not awaited: the pass must not wait out the drive's queues.
        void queue.close();
      }
      this.processorsByDrive.delete(driveId);
      this.pruneDeletedDrive(driveId);
    }
  }

  /** Synchronous: a purged drive's header is erased data. */
  private forgetPurgedHeaders(items: OperationWithContext[]): void {
    for (const op of items) {
      if (isPurgeMarker(op.operation)) {
        this.driveHeaders.delete(op.context.documentId);
        const read = this.headerReads.get(op.context.documentId);
        if (read) read.purged = true;
      }
    }
  }

  /** A drive's creation header; minimal once the drive's stream is purged. */
  private headerOf(
    driveId: string,
    documentType: string,
  ): Promise<PHDocumentHeader> {
    const cached = this.driveHeaders.get(driveId);
    if (cached) return Promise.resolve(cached);
    const inFlight = this.headerReads.get(driveId)?.header;
    if (inFlight) return inFlight;
    const read: HeaderRead = { purged: false };
    this.headerReads.set(driveId, read);
    read.header = this.readHeader(driveId, documentType, read);
    return read.header;
  }

  private async readHeader(
    driveId: string,
    documentType: string,
    read: HeaderRead,
  ): Promise<PHDocumentHeader> {
    let first: OperationWithContext | undefined;
    let headerOperations: OperationWithContext[] = [];
    await this.takeHeaderSlot();
    try {
      [first] = await this.operationIndex.getStreamAfter(
        { documentId: driveId, scope: "document", branch: "main" },
        0,
        undefined,
        1,
      );
      headerOperations = await this.operationIndex.getStreamAfter(
        { documentId: driveId, scope: "header", branch: "main" },
        0,
      );
    } catch (error) {
      this.logger.error(
        "Failed reading drive '@DriveId' header: @Error",
        driveId,
        error,
      );
    } finally {
      this.releaseHeaderSlot();
      if (this.headerReads.get(driveId) === read)
        this.headerReads.delete(driveId);
    }
    const creation = first && extractCreationHeader(first);
    // A purge routed during the read erased what it returned.
    if (!creation || read.purged) {
      return createMinimalDriveHeader(driveId, documentType);
    }
    const header = withCurrentSlug(creation, headerOperations);
    if (this.knownDrives.has(driveId) || this.deletedDrives.has(driveId)) {
      this.driveHeaders.set(driveId, header);
    }
    return header;
  }

  private async takeHeaderSlot(): Promise<void> {
    if (this.headerSlots > 0) {
      this.headerSlots--;
      return;
    }
    await new Promise<void>((resolve) => this.headerWaiters.push(resolve));
  }

  private releaseHeaderSlot(): void {
    const next = this.headerWaiters.shift();
    if (next) next();
    else this.headerSlots++;
  }

  /** Synchronous: the known drives this batch deletes. */
  protected findDriveDeletions(items: OperationWithContext[]): DriveDeletions {
    const deletions = new Map<string, OperationWithContext>();
    for (const op of items) {
      if (!isDriveDeletion(op)) continue;
      const driveId = extractDeletedDocumentId(op);
      if (!driveId || !this.knownDrives.has(driveId)) continue;
      const first = deletions.get(driveId);
      if (!first || op.context.ordinal < first.context.ordinal) {
        deletions.set(driveId, op);
      }
    }
    return deletions;
  }

  /** Synchronous: puts each processor's share of the batch on its queue. */
  protected enqueueRouted(
    items: OperationWithContext[],
    reserved: ReadonlySet<PendingSlot>,
    deletions: DriveDeletions = new Map(),
  ): Promise<void>[] {
    if (items.length === 0) return [];

    let lowest = items[0]!.context.ordinal;
    let highest = 0;
    for (const item of items) {
      lowest = Math.min(lowest, item.context.ordinal);
      highest = Math.max(highest, item.context.ordinal);
    }
    this.highestRoutedOrdinal = Math.max(this.highestRoutedOrdinal, highest);

    for (const slot of this.pendingSlots) {
      if (reserved.has(slot)) continue;
      slot.lowestRoutedOrdinal = Math.min(
        slot.lowestRoutedOrdinal ?? lowest,
        lowest,
      );
    }

    let check: LiveCheck | undefined;
    const checkOf = () => (check ??= this.checkPurged(items));

    const deliveries: Promise<void>[] = [];
    for (const { tracked, queue } of this.allBound()) {
      const deletion = deletions.get(tracked.driveId);
      if (deletion) {
        deliveries.push(
          this.deliverDeletion(tracked, queue, items, deletion, checkOf()),
        );
        continue;
      }
      const matching = items.filter((op) =>
        matchesFilter(op, tracked.record.filter),
      );
      if (matching.length > 0) {
        deliveries.push(queue.live(matching, checkOf()));
      } else {
        // Not awaited: the pass waits only on processors it delivers to.
        void queue.advance(highest);
      }
    }
    return deliveries;
  }

  // The batch through the deletion, then the deletion whatever the filter.
  private deliverDeletion(
    tracked: TrackedProcessor,
    queue: ProcessorQueue,
    items: OperationWithContext[],
    deletion: OperationWithContext,
    check: LiveCheck,
  ): Promise<void> {
    const through = deletion.context.ordinal;
    const share = items.filter(
      (op) =>
        op.context.ordinal < through &&
        matchesFilter(op, tracked.record.filter),
    );
    // Like live(): a pass never waits out a backfill; the row holds meanwhile.
    const behindReplay = queue.replaying;
    const settled = queue
      .erase(share, deletion, check)
      .then((delivered) => this.settleErased(tracked, delivered, deletion));
    this.holdErasure(tracked.factoryId, tracked.driveId, settled);
    return behindReplay ? Promise.resolve() : settled;
  }

  /** A delivered deletion deletes the row; a failed one keeps it, errored. */
  private settleErased(
    tracked: TrackedProcessor,
    delivered: boolean,
    deletion: OperationWithContext,
  ): Promise<void> {
    if (!delivered) {
      this.deletedDrives.set(tracked.driveId, deletion);
      this.trackOwedFailure(tracked, tracked.record, tracked);
      return this.writeCursor(tracked, tracked);
    }
    const deleted = this.deleteCursors(
      (row) => row.processorId === tracked.processorId,
    );
    this.pruneDeletedDrive(tracked.driveId);
    return Promise.all(deleted).then(() => undefined);
  }

  /** Keeps a failed deletion in getAll(); retry() delivers it again. */
  private trackOwedFailure(
    owner: CursorOwner,
    record: ProcessorRecord,
    state: ProcessorCursorState,
  ): void {
    const { processorId, factoryId, driveId, processorIndex } = owner;
    this.owedFailures.set(processorId, {
      processorId,
      factoryId,
      driveId,
      processorIndex,
      record,
      lastOrdinal: state.lastOrdinal,
      status: "errored",
      lastError: state.lastError,
      lastErrorTimestamp: state.lastErrorTimestamp,
      floor: 0,
      runFrom: state.lastOrdinal,
      phase: "errored",
      retry: () => this.retryOwed(factoryId, driveId),
      name: resolveProcessorNames([record])[0],
      driveLabel: this.driveLabelOf(driveId),
      timing: () => undefined,
    });
  }

  /** Waits out the failed delivery, which may still be settling, then retries. */
  private async retryOwed(factoryId: string, driveId: string): Promise<void> {
    const factory = this.factoryRegistry.get(factoryId);
    if (!factory) return;
    await this.eraseOwedDrive(factoryId, factory, driveId);
  }

  /** Forgets a deleted drive once no cursor row owes its deletion. */
  private pruneDeletedDrive(driveId: string): void {
    for (const row of this.cursorCache.values()) {
      if (row.driveId === driveId) return;
    }
    this.deletedDrives.delete(driveId);
    if (!this.knownDrives.has(driveId)) this.driveHeaders.delete(driveId);
  }

  /** Delivers each deleted drive's deletion its rows of `factoryId` still owe. */
  private eraseOwed(
    factoryId: string,
    factory: ProcessorFactory,
    previous?: Promise<void>,
  ): void {
    const owesAny = [...this.cursorCache.values()].some(
      (row) =>
        row.factoryId === factoryId && this.deletedDrives.has(row.driveId),
    );
    if (!owesAny || this.stopped) return;

    void (async () => {
      // A re-registered factory starts once its previous instance is gone.
      await previous;
      if (this.factoryRegistry.get(factoryId) !== factory) return;
      const owed = new Set<string>();
      for (const row of this.cursorCache.values()) {
        if (
          row.factoryId === factoryId &&
          this.deletedDrives.has(row.driveId)
        ) {
          owed.add(row.driveId);
        }
      }
      await Promise.all(
        [...owed].map((driveId) =>
          this.eraseOwedDrive(factoryId, factory, driveId),
        ),
      );
    })().catch((error: unknown) => {
      this.logger.error(
        "Owed deletions of '@FactoryId' failed: @Error",
        factoryId,
        error,
      );
    });
  }

  /** After any delivery of the pair's deletion in flight, if still owed. */
  private async eraseOwedDrive(
    factoryId: string,
    factory: ProcessorFactory,
    driveId: string,
  ): Promise<void> {
    const key = `${factoryId}:${driveId}`;
    for (let held = this.erasing.get(key); held; held = this.erasing.get(key)) {
      await held;
    }
    if (this.stopped || this.factoryRegistry.get(factoryId) !== factory) return;
    const owes = [...this.cursorCache.values()].some(
      (row) => row.factoryId === factoryId && row.driveId === driveId,
    );
    const deletion = this.deletedDrives.get(driveId);
    if (!owes || !deletion) return;
    await this.eraseDrive(factoryId, factory, driveId, deletion);
  }

  /** Marks the pair's deletion as being delivered until `erasure` settles. */
  private holdErasure(
    factoryId: string,
    driveId: string,
    erasure: Promise<unknown>,
  ): void {
    const key = `${factoryId}:${driveId}`;
    const held = Promise.allSettled([this.erasing.get(key), erasure]).then(
      () => undefined,
    );
    this.erasing.set(key, held);
    void held.then(() => {
      if (this.erasing.get(key) === held) this.erasing.delete(key);
    });
  }

  /** Runs `erase` unless the pair's deletion is already being delivered. */
  private async claimErasure(
    factoryId: string,
    driveId: string,
    erase: () => Promise<void>,
  ): Promise<boolean> {
    if (this.erasing.has(`${factoryId}:${driveId}`)) return false;
    let release!: () => void;
    this.holdErasure(
      factoryId,
      driveId,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    try {
      await erase();
    } finally {
      release();
    }
    return true;
  }

  private async eraseDrive(
    factoryId: string,
    factory: ProcessorFactory,
    driveId: string,
    deletion: OperationWithContext,
  ): Promise<void> {
    await this.claimErasure(factoryId, driveId, async () => {
      const header = await this.headerOf(
        driveId,
        deletion.context.documentType,
      );
      const slot = { factoryId, driveId };
      const records = await this.runFactory(slot, factory, header);
      // A failed run leaves the rows owed until the factory runs again.
      if (!records) return;
      await this.eraseRecords(factoryId, driveId, deletion, records);
    });
  }

  /** The deletion to each record a row owes it to, then every disconnect. */
  private async eraseRecords(
    factoryId: string,
    driveId: string,
    deletion: OperationWithContext,
    records: ProcessorRecord[],
  ): Promise<void> {
    const ids = resolveProcessorSlots(records, this.legacyProcessorIds);
    const delivered = new Set<string>();
    const failed = new Map<string, unknown>();
    const recordOf = new Map<string, ProcessorRecord>();
    await Promise.all(
      records.map(async (record, i) => {
        const processorId = `${factoryId}:${driveId}:${ids[i]}`;
        if (this.cursorCache.has(processorId)) {
          recordOf.set(processorId, record);
          try {
            await record.processor.onOperations([deletion]);
            delivered.add(processorId);
          } catch (error) {
            failed.set(processorId, error);
            this.logger.error(
              "Processor '@ProcessorId' failed on its drive's deletion: @Error",
              processorId,
              error,
            );
          }
        }
        await this.discard(
          { factoryId, driveId },
          record.processor.onDisconnect.bind(record.processor),
        );
      }),
    );

    const writes: Promise<void>[] = [];
    for (const row of this.cursorCache.values()) {
      if (row.factoryId !== factoryId || row.driveId !== driveId) continue;
      if (delivered.has(row.processorId)) continue;
      if (!failed.has(row.processorId)) {
        // A run that threw inside a wrapper reads as no records: stay owed.
        this.logger.warn(
          "Factory '@FactoryId' made no processor '@ProcessorId' for deleted drive '@DriveId'; its deletion stays owed",
          factoryId,
          row.processorId,
          driveId,
        );
        continue;
      }
      const error = failed.get(row.processorId);
      const state: ProcessorCursorState = {
        lastOrdinal: row.lastOrdinal,
        status: "errored",
        lastError: error instanceof Error ? error.message : String(error),
        lastErrorTimestamp: new Date(),
      };
      this.trackOwedFailure(row, recordOf.get(row.processorId)!, state);
      writes.push(this.writeCursor(row, state));
    }
    for (const processorId of delivered) this.owedFailures.delete(processorId);
    writes.push(...this.deleteCursors((row) => delivered.has(row.processorId)));
    this.pruneDeletedDrive(driveId);
    await Promise.all(writes);
  }

  /** Started at routing; takes no purge lock, since processors hold none. */
  private checkPurged(items: OperationWithContext[]): LiveCheck {
    const ids = purgeCandidates(items);
    const purged =
      ids.length === 0
        ? Promise.resolve<ReadonlySet<string>>(new Set())
        : findPurged(this.db, ids);
    // Observed here: a closed queue drops the task that would await it.
    purged.catch(() => undefined);
    return { purged };
  }

  /** Synchronous: binds records, or discards them if the slot was cancelled. */
  protected bind(
    slot: PendingSlot,
    records: ProcessorRecord[] | undefined,
    creationOrdinal: number,
    creationItems: OperationWithContext[] | undefined,
  ): { persisted: Promise<void>; delivered: Promise<void> } {
    const released = this.pendingSlots.delete(slot);
    // A failed or empty run leaves the factory's cursors for the drive alone.
    if (!records || records.length === 0) {
      const settled = Promise.resolve();
      return { persisted: settled, delivered: settled };
    }
    // A run that settles after shutdown binds nothing: no queue would close.
    if (!released || this.stopped) {
      const settled = this.discardRecords(slot, records);
      return { persisted: settled, delivered: settled };
    }

    const { factoryId, driveId, lowestRoutedOrdinal } = slot;
    const ids = resolveProcessorSlots(records, this.legacyProcessorIds);
    const names = resolveProcessorNames(records);
    const bound: Bound[] = records.map((record, i) =>
      this.track(
        slot,
        record,
        i,
        `${factoryId}:${driveId}:${ids[i]}`,
        names[i]!,
        creationOrdinal,
        lowestRoutedOrdinal,
      ),
    );

    const drive = this.processorsByDrive.get(driveId) ?? [];
    this.processorsByDrive.set(driveId, [...drive, ...bound]);

    // Cursors this factory no longer produces for the drive are orphans.
    const liveIds = new Set(bound.map((b) => b.tracked.processorId));
    const writes = this.deleteCursors(
      (row) =>
        row.factoryId === factoryId &&
        row.driveId === driveId &&
        !liveIds.has(row.processorId),
    );
    for (const { tracked } of bound) {
      writes.push(this.writeCursor(tracked, tracked));
    }

    const deliveries: Promise<void>[] = [];
    for (const { tracked, queue } of bound) {
      const missed =
        tracked.lastOrdinal < slot.reservedAt ||
        lowestRoutedOrdinal !== undefined;
      // Not awaited: a replay paced by the catch-up priority, stopped at
      // level 0, would hold up the commit and every processor's projection.
      if (tracked.status === "active" && missed) void queue.backfill();
      const matching = creationItems?.filter((op) =>
        matchesFilter(op, tracked.record.filter),
      );
      if (matching && matching.length > 0) {
        deliveries.push(queue.live(matching, this.checkPurged(matching)));
      }
    }

    return {
      persisted: Promise.all(writes).then(() => undefined),
      delivered: Promise.all(deliveries).then(() => undefined),
    };
  }

  /** A cancelled slot's records; on a deleted drive they pay what rows owe. */
  private async discardRecords(
    slot: PendingSlot,
    records: ProcessorRecord[],
  ): Promise<void> {
    const { factoryId, driveId } = slot;
    const deletion = this.stopped ? undefined : this.deletedDrives.get(driveId);
    const erased =
      deletion !== undefined &&
      (await this.claimErasure(factoryId, driveId, () =>
        this.eraseRecords(factoryId, driveId, deletion, records),
      ));
    if (erased) return;
    await Promise.all(
      records.map((record) =>
        this.discard(
          slot,
          record.processor.onDisconnect.bind(record.processor),
        ),
      ),
    );
  }

  /** Synchronous: removes a factory's slots and processors; releases its rows. */
  protected removeFactory(identifier: string): Promise<void>[] {
    if (!this.factoryRegistry.delete(identifier)) return [];
    for (const [processorId, failure] of this.owedFailures) {
      if (failure.factoryId === identifier)
        this.owedFailures.delete(processorId);
    }

    // Deletions in delivery are not waited on; their pairs stay claimed.
    const closing: Promise<void>[] = [];
    for (const slot of this.pendingSlots) {
      if (slot.factoryId !== identifier) continue;
      this.pendingSlots.delete(slot);
      if (slot.settled) closing.push(slot.settled);
    }

    for (const [driveId, drive] of this.processorsByDrive) {
      const remaining: Bound[] = [];
      for (const b of drive) {
        if (b.tracked.factoryId === identifier) {
          closing.push(b.queue.close());
        } else {
          remaining.push(b);
        }
      }
      if (remaining.length > 0) {
        this.processorsByDrive.set(driveId, remaining);
      } else {
        this.processorsByDrive.delete(driveId);
      }
    }

    if (closing.length > 0) {
      const drained = Promise.all([
        this.draining.get(identifier),
        ...closing,
      ]).then(() => undefined);
      this.draining.set(identifier, drained);
      void drained.then(() => {
        if (this.draining.get(identifier) === drained) {
          this.draining.delete(identifier);
        }
      });
    }

    return this.releaseCursors(identifier);
  }

  private findBound(processorId: string): Bound | undefined {
    for (const bounds of this.processorsByDrive.values()) {
      const found = bounds.find(
        (bound) => bound.tracked.processorId === processorId,
      );
      if (found) return found;
    }
    return undefined;
  }

  /** The target and the processors of its drive and factory sharing what it derived. */
  private clearGroupOf(target: TrackedProcessor): Bound[] {
    const scope = target.record.processor.clearScope;
    return (this.processorsByDrive.get(target.driveId) ?? []).filter(
      ({ tracked }) =>
        tracked.factoryId === target.factoryId &&
        (tracked.record.processor === target.record.processor ||
          (scope !== undefined &&
            tracked.record.processor.clearScope === scope)),
    );
  }

  /** Holds every member's queue, clears each processor once, then replays all from their floors. */
  private async clearAndReplay(members: Bound[]): Promise<void> {
    let waiting = members.length;
    let allHeld!: () => void;
    const held = new Promise<void>((resolve) => (allHeld = resolve));
    let release!: (error?: Error) => void;
    const cleared = new Promise<void>((resolve, reject) => {
      release = (error) => (error ? reject(error) : resolve());
    });
    // Each gate settles without an unhandled rejection; the rewinds report it.
    cleared.catch(() => undefined);
    const rewinds = members.map(({ tracked, queue }) =>
      queue.rewind(tracked.floor, () => {
        waiting--;
        if (waiting === 0) allHeld();
        return cleared;
      }),
    );
    const early = Promise.race(
      rewinds.map((rewind) => rewind.then(() => new Promise<never>(() => {}))),
    );
    try {
      await Promise.race([held, early]);
    } catch (error) {
      release(error instanceof Error ? error : new Error(String(error)));
      await Promise.allSettled(rewinds);
      throw error;
    }
    const processors = new Set(members.map((m) => m.tracked.record.processor));
    try {
      for (const processor of processors) {
        await processor.clear!();
      }
    } catch (error) {
      const failure = new Error(
        `Clearing processor ${JSON.stringify(members[0]!.tracked.processorId)} failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
      release(failure);
      await Promise.allSettled(rewinds);
      throw failure;
    }
    release();
    await Promise.all(rewinds);
  }

  // A drive deleted before the factory's next registration still owes its rows.
  private releaseCursors(factoryId: string): Promise<void>[] {
    const writes: Promise<void>[] = [];
    for (const row of this.cursorCache.values()) {
      if (row.factoryId !== factoryId) continue;
      if (row.status === RELEASED_CURSOR_STATUS) continue;
      if (this.deletedDrives.has(row.driveId)) continue;
      const released = { ...row, status: RELEASED_CURSOR_STATUS };
      this.cursorCache.set(row.processorId, released);
      writes.push(
        this.lane(row.processorId, () =>
          this.db
            .updateTable("ProcessorCursor")
            .set({ status: RELEASED_CURSOR_STATUS, updatedAt: new Date() })
            .where("processorId", "=", row.processorId)
            .execute(),
        ),
      );
    }
    return writes;
  }

  private reserveSlot(
    factoryId: string,
    factory: ProcessorFactory,
    driveId: string,
    driveHeader: PHDocumentHeader | Promise<PHDocumentHeader>,
    creationOrdinal: number,
    creationItems: OperationWithContext[] | undefined,
    awaitDelivery: boolean,
    previous?: Promise<void>,
  ): { slot: PendingSlot; run: FactoryRun } {
    const slot: PendingSlot = {
      factoryId,
      driveId,
      reservedAt: this.highWater(),
      lowestRoutedOrdinal: undefined,
      settled: undefined,
    };
    this.pendingSlots.add(slot);

    const run = async () => {
      const bound = (async () => {
        // A re-registered factory starts once its previous instance is gone.
        await previous;
        const header = await driveHeader;
        const records = await this.runFactory(slot, factory, header);
        return this.bind(slot, records, creationOrdinal, creationItems);
      })();
      slot.settled = bound.then(({ persisted }) => persisted);
      const { persisted, delivered } = await bound;
      await (awaitDelivery ? Promise.all([persisted, delivered]) : persisted);
    };

    return { slot, run };
  }

  private async runFactory(
    slot: Pick<PendingSlot, "factoryId" | "driveId">,
    factory: ProcessorFactory,
    driveHeader: PHDocumentHeader,
  ): Promise<ProcessorRecord[] | undefined> {
    try {
      return await factory(driveHeader);
    } catch (error) {
      this.logger.error(
        "Factory '@FactoryId' failed for drive '@DriveId': @Error",
        slot.factoryId,
        slot.driveId,
        error,
      );
      return undefined;
    }
  }

  private track(
    slot: PendingSlot,
    record: ProcessorRecord,
    processorIndex: number,
    processorId: string,
    name: string,
    creationOrdinal: number,
    lowestRoutedOrdinal: number | undefined,
  ): Bound {
    const cached = this.cursorCache.get(processorId);
    let floor = 0;
    let cursor: ProcessorCursorState;
    // A released row starts the processor afresh, as if it had none.
    if (cached && cached.status !== RELEASED_CURSOR_STATUS) {
      // An active row's error is from a lookup outage; this run starts unparked.
      const errored = cached.status !== "active";
      cursor = {
        lastOrdinal: cached.lastOrdinal,
        status: cached.status as ProcessorCursorState["status"],
        lastError: errored ? (cached.lastError ?? undefined) : undefined,
        lastErrorTimestamp: errored
          ? (cached.lastErrorTimestamp ?? undefined)
          : undefined,
      };
    } else {
      if (record.startFrom === "current") floor = creationOrdinal - 1;
      cursor = {
        lastOrdinal: floor,
        status: "active",
        lastError: undefined,
        lastErrorTimestamp: undefined,
      };
    }
    if (lowestRoutedOrdinal !== undefined) {
      cursor.lastOrdinal = Math.max(
        floor,
        Math.min(cursor.lastOrdinal, lowestRoutedOrdinal - 1),
      );
    }

    const driveLabel = this.driveLabelOf(slot.driveId);
    const stats = this.statsFor({
      processorId,
      name,
      driveLabel,
      factoryId: slot.factoryId,
      driveId: slot.driveId,
    });
    const tracked: TrackedProcessor = {
      processorId,
      factoryId: slot.factoryId,
      driveId: slot.driveId,
      processorIndex,
      record,
      ...cursor,
      floor,
      runFrom: cursor.lastOrdinal,
      phase: cursor.status === "errored" ? "errored" : "live",
      retry: () => queue.retry(),
      name,
      driveLabel,
      timing: () => stats.snapshot(),
      queueDepth: () => queue.depth,
    };
    const queue = new ProcessorQueue({
      processorId,
      processor: record.processor,
      filter: record.filter,
      cursor: tracked,
      progress: tracked,
      floor,
      readSince: (ordinal, limit) =>
        this.operationIndex.getSinceOrdinal(ordinal, { cursor: "", limit }),
      backfillSlots: this.catchUpPriority.slots,
      pageSize: () => this.catchUpPriority.pageSize(),
      betweenPages: (closing) => this.catchUpPriority.betweenPages(closing),
      quickReplay: record.replayState === "operations",
      replayState: () =>
        startReplayState(record.replayState ?? "latest", {
          snapshots: (ids, branches) => this.readSnapshots(ids, branches),
          exact: (operations) => this.rebuildStateForOperations(operations),
          passedWithoutState: (passes) =>
            this.logStatelessPasses(processorId, passes),
        }),
      routedThrough: () => this.highWater(),
      confirmedThrough: () => this.lastOrdinal,
      persist: (state) => this.writeCursor(tracked, state),
      purged: (ids) => findPurged(this.db, ids),
      stats,
      delivered: this.delivered,
      logger: this.logger,
    });
    return { tracked, queue };
  }

  /** A rebind keeps the stats; a new name means the id changed hands. */
  private statsFor(identity: ProcessorStatsIdentity): ProcessorStats {
    const existing = this.stats.get(identity.processorId);
    if (existing?.name === identity.name) {
      existing.rebind(identity);
      return existing;
    }
    const stats = new ProcessorStats(
      this.processorTiming,
      identity,
      this.logger,
    );
    this.stats.set(identity.processorId, stats);
    return stats;
  }

  private driveLabelOf(driveId: string): string {
    const header = this.driveHeaders.get(driveId);
    return header?.slug || header?.name || driveId;
  }

  /** Every queue's sizes summed, and the fullest queues, for telemetry. */
  queueStats(top = 20): {
    totals: Record<string, number>;
    largest: ProcessorQueueStats[];
  } {
    const all = [...this.allBound()].map(({ queue }) => queue.stats());
    const totals: Record<string, number> = {
      processors: all.length,
      tasks: 0,
      liveTasks: 0,
      bufferedLiveOps: 0,
      replaying: 0,
      unrouted: 0,
      opsDeliveredLive: this.delivered.live,
      opsDeliveredReplay: this.delivered.replay,
    };
    for (const queue of all) {
      totals.tasks! += queue.tasks;
      totals.liveTasks! += queue.liveTasks;
      totals.bufferedLiveOps! += queue.bufferedLiveOps;
      totals.replaying! += queue.replaying > 0 ? 1 : 0;
      totals.unrouted! += queue.unrouted;
    }
    const largest = all
      .sort((a, b) => b.bufferedLiveOps - a.bufferedLiveOps)
      .slice(0, top);
    return { totals, largest };
  }

  /** Resolves once every queue has taken the latest cursor advance. */
  whenCursorsAdvanced(): Promise<void> {
    return this.advancing;
  }

  /**
   * A processor's cursor never passes the manager's, so each one above it goes
   * back with it: the manager routes everything above it again, and a
   * processor bound later backfills from there.
   */
  protected override onCursorRewound(
    appliedThrough: number,
    indexHead: number,
  ): void {
    this.highestRoutedOrdinal = Math.min(
      this.highestRoutedOrdinal,
      appliedThrough,
    );
    const bound = new Set<string>();
    for (const { tracked, queue } of this.allBound()) {
      bound.add(tracked.processorId);
      if (tracked.lastOrdinal <= appliedThrough) continue;
      this.warnRewound(
        tracked.processorId,
        tracked.lastOrdinal,
        appliedThrough,
        indexHead,
      );
      void queue.lowerCursor(appliedThrough);
    }
    for (const row of [...this.cursorCache.values()]) {
      if (bound.has(row.processorId)) continue;
      if (row.status === RELEASED_CURSOR_STATUS) continue;
      if (row.lastOrdinal <= appliedThrough) continue;
      this.warnRewound(
        row.processorId,
        row.lastOrdinal,
        appliedThrough,
        indexHead,
      );
      void this.writeCursor(row, {
        lastOrdinal: appliedThrough,
        status: row.status as ProcessorCursorState["status"],
        lastError: row.lastError ?? undefined,
        lastErrorTimestamp: row.lastErrorTimestamp ?? undefined,
      });
    }
  }

  /** Every bound processor may now move up to the manager's cursor. */
  protected override onCursorAdvanced(appliedThrough: number): void {
    const advances: Promise<void>[] = [];
    for (const { queue } of this.allBound()) {
      advances.push(queue.advance(appliedThrough));
    }
    this.advancing = Promise.all(advances).then(() => undefined);
  }

  private async discard(
    slot: Pick<PendingSlot, "factoryId" | "driveId">,
    disconnect: () => Promise<void>,
  ): Promise<void> {
    try {
      await disconnect();
    } catch (error) {
      this.logger.error(
        "Error disconnecting discarded processor for '@FactoryId' on '@DriveId': @Error",
        slot.factoryId,
        slot.driveId,
        error,
      );
    }
  }

  private warnRewound(
    processorId: string,
    from: number,
    to: number,
    indexHead: number,
  ): void {
    this.logger.warn(
      "Processor '@ProcessorId' cursor @From rewound to @To with the processor manager's; the highest ordinal in the operation index is @Head",
      processorId,
      from,
      to,
      indexHead,
    );
  }

  private highWater(): number {
    return Math.max(this.lastOrdinal, this.highestRoutedOrdinal);
  }

  private *allBound(): Iterable<Bound> {
    for (const drive of this.processorsByDrive.values()) {
      yield* drive;
    }
  }

  private *allTrackedProcessors(): Iterable<TrackedProcessor> {
    for (const { tracked } of this.allBound()) {
      yield tracked;
    }
    yield* this.owedFailures.values();
  }

  private isDriveCreation(op: OperationWithContext): boolean {
    return (
      op.operation.action.type === "CREATE_DOCUMENT" &&
      this.driveContainerTypes.has(op.context.documentType)
    );
  }

  /**
   * One line per document a replay page passed on without state. A deleted
   * document is expected and logged at debug; a state that could not be
   * rebuilt is a fault the processor cannot see, so it is a warning with the
   * first error.
   */
  private logStatelessPasses(
    processorId: string,
    passes: StatelessPass[],
  ): void {
    const byDocument = new Map<
      string,
      {
        reason: StatelessPass["reason"];
        count: number;
        from: number;
        to: number;
        error?: unknown;
      }
    >();
    for (const pass of passes) {
      const { documentId, scope, branch } = pass.operation.context;
      const key = `${documentId} ${scope} ${branch} ${pass.reason}`;
      const index = pass.operation.operation.index;
      const entry = byDocument.get(key);
      if (entry) {
        entry.count++;
        entry.from = Math.min(entry.from, index);
        entry.to = Math.max(entry.to, index);
        entry.error ??= pass.error;
      } else {
        byDocument.set(key, {
          reason: pass.reason,
          count: 1,
          from: index,
          to: index,
          error: pass.error,
        });
      }
    }
    for (const [key, entry] of byDocument) {
      const [documentId, scope, branch] = key.split(" ");
      if (entry.reason === "deleted") {
        this.logger.debug(
          "Replay for '@ProcessorId' delivered @Count operation(s) of deleted document '@DocumentId' (@Scope/@Branch) without state",
          processorId,
          entry.count,
          documentId,
          scope,
          branch,
        );
      } else {
        this.logger.warn(
          "Replay for '@ProcessorId' delivered @Count operation(s) of '@DocumentId' (@Scope/@Branch, indexes @From-@To) without state: it could not be rebuilt: @Error",
          processorId,
          entry.count,
          documentId,
          scope,
          branch,
          entry.from,
          entry.to,
          entry.error,
        );
      }
    }
  }

  private readSnapshots(
    documentIds: string[],
    branches: string[],
  ): Promise<ReplaySnapshotRow[]> {
    return this.db
      .selectFrom("DocumentSnapshot")
      .select([
        "documentId",
        "scope",
        "branch",
        "content",
        "lastOperationIndex",
        "isDeleted",
      ])
      .where("documentId", "in", documentIds)
      .where("branch", "in", branches)
      .execute();
  }

  private async discoverExistingDrives(): Promise<void> {
    const drives = await this.db
      .selectFrom("DocumentSnapshot")
      .select(["documentId", "documentType"])
      .where("documentType", "in", [...this.driveContainerTypes])
      .where("isDeleted", "=", false)
      .execute();

    for (const drive of drives) {
      this.knownDrives.set(drive.documentId, drive.documentType);
    }
  }

  /** Cursor rows of a drive that is gone: find the deletion they still owe. */
  private async discoverDeletedDrives(): Promise<void> {
    const driveIds = new Set<string>();
    for (const row of this.cursorCache.values()) {
      if (!this.knownDrives.has(row.driveId)) driveIds.add(row.driveId);
    }
    for (const driveId of driveIds) {
      try {
        await this.discoverDeletedDrive(driveId);
      } catch (error) {
        this.logger.error(
          "Failed reading deleted drive '@DriveId': @Error",
          driveId,
          error,
        );
      }
    }
  }

  private async discoverDeletedDrive(driveId: string): Promise<void> {
    const key = { documentId: driveId, scope: "document", branch: "main" };
    let header: PHDocumentHeader | undefined;
    let deletion: OperationWithContext | undefined;
    let after = 0;
    for (;;) {
      const page = await this.operationIndex.getStreamAfter(
        key,
        after,
        undefined,
        DRIVE_STREAM_PAGE,
      );
      for (const op of page) {
        header ??= extractCreationHeader(op);
        if (
          !deletion &&
          isDriveDeletion(op) &&
          extractDeletedDocumentId(op) === driveId
        ) {
          deletion = op;
        }
      }
      if (page.length < DRIVE_STREAM_PAGE) break;
      after = page.at(-1)!.context.ordinal;
    }
    if (!deletion) return;
    this.deletedDrives.set(driveId, deletion);
    if (header) this.driveHeaders.set(driveId, header);
  }

  private async loadAllCursors(): Promise<void> {
    const rows = await this.db
      .selectFrom("ProcessorCursor")
      .selectAll()
      .execute();

    for (const row of rows) {
      this.cursorCache.set(row.processorId, row);
      this.persistedOrdinals.set(row.processorId, row.lastOrdinal);
    }
  }

  private lane(
    processorId: string,
    write: () => Promise<unknown>,
  ): Promise<void> {
    const previous = this.cursorWrites.get(processorId) ?? Promise.resolve();
    const next = previous.then(write).then(
      () => undefined,
      (error: unknown) => {
        this.logger.error(
          "Failed to write cursor for '@ProcessorId': @Error",
          processorId,
          error,
        );
      },
    );
    this.cursorWrites.set(processorId, next);
    void next.then(() => {
      if (this.cursorWrites.get(processorId) === next) {
        this.cursorWrites.delete(processorId);
      }
    });
    return next;
  }

  private writeCursor(
    tracked: CursorOwner,
    state: ProcessorCursorState,
  ): Promise<void> {
    const now = new Date();
    const row: ProcessorCursorRow = {
      processorId: tracked.processorId,
      factoryId: tracked.factoryId,
      driveId: tracked.driveId,
      processorIndex: tracked.processorIndex,
      lastOrdinal: state.lastOrdinal,
      status: state.status,
      lastError: state.lastError ?? null,
      lastErrorTimestamp: state.lastErrorTimestamp ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.cursorCache.set(row.processorId, row);

    return this.lane(row.processorId, async () => {
      const expected = this.persistedOrdinals.get(row.processorId);
      if (expected === undefined) {
        await this.insertCursor(row, now);
        return;
      }
      const result = await this.db
        .updateTable("ProcessorCursor")
        .set({
          lastOrdinal: row.lastOrdinal,
          status: row.status,
          lastError: row.lastError,
          lastErrorTimestamp: row.lastErrorTimestamp,
          updatedAt: now,
        })
        .where("processorId", "=", row.processorId)
        .where("lastOrdinal", "=", expected)
        .executeTakeFirst();
      if (Number(result.numUpdatedRows) > 0) {
        this.persistedOrdinals.set(row.processorId, row.lastOrdinal);
        return;
      }
      await this.reconcileCursor(tracked, row, now);
    });
  }

  private async insertCursor(
    row: ProcessorCursorRow,
    now: Date,
  ): Promise<void> {
    await this.db
      .insertInto("ProcessorCursor")
      .values({
        processorId: row.processorId,
        factoryId: row.factoryId,
        driveId: row.driveId,
        processorIndex: row.processorIndex,
        lastOrdinal: row.lastOrdinal,
        status: row.status,
        lastError: row.lastError,
        lastErrorTimestamp: row.lastErrorTimestamp,
        updatedAt: now,
      })
      .onConflict((oc) =>
        oc.column("processorId").doUpdateSet({
          lastOrdinal: row.lastOrdinal,
          status: row.status,
          lastError: row.lastError,
          lastErrorTimestamp: row.lastErrorTimestamp,
          updatedAt: now,
        }),
      )
      .execute();
    this.persistedOrdinals.set(row.processorId, row.lastOrdinal);
  }

  /** A failed compare-and-set: a lowered row resets the cursor and backfills. */
  private async reconcileCursor(
    tracked: CursorOwner,
    row: ProcessorCursorRow,
    now: Date,
  ): Promise<void> {
    const stored = await this.db
      .selectFrom("ProcessorCursor")
      .select("lastOrdinal")
      .where("processorId", "=", row.processorId)
      .executeTakeFirst();
    if (stored === undefined) {
      await this.insertCursor(row, now);
      return;
    }
    this.persistedOrdinals.set(row.processorId, stored.lastOrdinal);
    if (stored.lastOrdinal >= row.lastOrdinal) return;

    this.logger.info(
      "Processor '@ProcessorId' cursor lowered externally from @Old to @New; replaying",
      row.processorId,
      row.lastOrdinal,
      stored.lastOrdinal,
    );
    tracked.lastOrdinal = stored.lastOrdinal;
    row.lastOrdinal = stored.lastOrdinal;
    for (const bound of this.allBound()) {
      if (bound.tracked.processorId === row.processorId) {
        void bound.queue.backfill();
      }
    }
  }

  private deleteCursors(
    matches: (row: ProcessorCursorRow) => boolean,
  ): Promise<void>[] {
    const deletes: Promise<void>[] = [];
    for (const [processorId, row] of this.cursorCache) {
      if (!matches(row)) continue;
      this.cursorCache.delete(processorId);
      this.persistedOrdinals.delete(processorId);
      this.stats.delete(processorId);
      deletes.push(
        this.lane(processorId, () =>
          this.db
            .deleteFrom("ProcessorCursor")
            .where("processorId", "=", processorId)
            .execute(),
        ),
      );
    }
    return deletes;
  }
}
