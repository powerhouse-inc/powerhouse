import { resolveFeatureFlags } from "../core/feature-flags.js";
import type {
  HoldReason,
  Operation,
  PeerCapability,
  PeerManifest,
  ProtocolVersions,
  Supports,
} from "@powerhousedao/shared/document-model";
import {
  coversLocal,
  DOCUMENT_PURGE_PROTOCOL,
  isOlderManifest,
  isPurgeMarker,
  holdReason,
  legacySupports,
  localPeerManifest,
  localSupports,
  PEER_CAPABILITIES,
  peerSupports,
  purgedProtocolVersions,
} from "@powerhousedao/shared/document-model";
import type { ILogger } from "document-model";
import type {
  DriveCollectionId,
  IOperationIndex,
} from "../cache/operation-index-types.js";
import type {
  BatchLoadRequest,
  BatchLoadResult,
  IReactor,
} from "../core/types.js";
import type { ISettledWatermark } from "../catch-up/types.js";
import type { IEventBus } from "../events/interfaces.js";
import {
  ReactorEventTypes,
  type JobFailedEvent,
  type JobWriteReadyEvent,
} from "../events/types.js";
import { JobAwaiter } from "../shared/awaiter.js";
import { DocumentPurgedError } from "../shared/errors.js";
import {
  cursorProtectedLoadMeta,
  JobStatus,
  type ErrorInfo,
  type ShutdownStatus,
} from "../shared/types.js";
import type {
  DeadLetterRecord,
  ISyncCursorStorage,
  ISyncDeadLetterStorage,
  ISyncHoldStorage,
  ISyncPurgeRefusalStorage,
  ISyncReceivedMarkerStorage,
  ISyncRemoteStorage,
  SyncHoldRecord,
} from "../storage/interfaces.js";
import { BatchAggregator, type PreparedBatch } from "./batch-aggregator.js";
import {
  pendingDelivery,
  type DeliveryLookup,
  type IDeliveryTracking,
  type PendingDelivery,
} from "./delivery-tracking.js";
import {
  ChannelError,
  GraphQLRequestError,
  InvalidDeadLetterCursorError,
  isDriveAuthError,
  SyncRepairRefusedError,
} from "./errors.js";
import type {
  IChannel,
  IChannelFactory,
  ISyncAdmin,
  ISyncManager,
  Remote,
  RemoteMeta,
} from "./interfaces.js";
import { calculateBackoffDelay } from "./channels/interval-poll-timer.js";
import { InMemorySyncHoldStorage } from "./memory-hold-storage.js";
import { InMemorySyncPurgeRefusalStorage } from "./memory-purge-refusal-storage.js";
import { InMemorySyncReceivedMarkerStorage } from "./memory-received-marker-storage.js";
import {
  MAX_POLLED_REFUSALS,
  type IPurgeRefusalRecorder,
  type PolledMarkerRefusal,
} from "./purge-refusals.js";
import { createPeerAgreement, type IPeerAgreement } from "./peer-agreement.js";
import type { IMailbox } from "./mailbox.js";
import { SyncAwaiter } from "./sync-awaiter.js";
import {
  deriveConnectionHealth,
  type DeadLetterPage,
  type ISyncInspector,
  type RemoteCursorInfo,
  type RemoteSyncInspection,
} from "./sync-inspection.js";
import { SyncOperation } from "./sync-operation.js";
import {
  SyncStatusTracker,
  type SyncStatus,
  type SyncStatusChangeCallback,
} from "./sync-status-tracker.js";
import type {
  ChannelConfig,
  ConnectionStateChangedEvent,
  DeadLetterAddedEvent,
  LocalPeer,
  PurgeLookup,
  RemoteFilter,
  RemoteOptions,
  RemoteRecord,
  SyncHeldEvent,
  SyncHold,
  SyncOperationErrorType,
  SyncPurgeRefusedEvent,
  SyncReleasedEvent,
  SyncResult,
} from "./types.js";
import {
  ChannelErrorSource,
  RemotePersistence,
  SyncEventTypes,
  SyncOperationStatus,
} from "./types.js";
import {
  batchOperationsByDocument,
  chunkSyncOperations,
  classifyJobFailure,
  createIdleHealth,
  filterForRemote,
  quarantinesDocument,
  splitTrailingSameTimestampRun,
  syncOperationErrorType,
  toOperationWithContext,
  trimMailboxFromBatch,
} from "./utils.js";
import type { OperationWithContext } from "@powerhousedao/shared/document-model";

export type SyncManagerConfig = {
  maxDeadLettersPerRemote: number;
  maxInboxBatchSize: number;
  /**
   * How many operations may sit in one remote's outbox waiting to be taken.
   *
   * Serving can withhold an entry indefinitely -- a subject whose policy never
   * widens is served that entry never -- so without a bound the outbox is a leak
   * with a policy behind it. Past the cap the newest entries are evicted rather
   * than the oldest, which keeps what remains a contiguous run from the cursor,
   * and evicting is not dropping: the cursor is held below the evicted floor, so
   * the next refill derives them again from the operation index.
   */
  maxHeldOperationsPerRemote: number;
  /**
   * How long a serving channel may go unpolled before an outbox past its bound
   * is removed rather than evicted.
   *
   * Evicting a channel nobody polls derives the same operations again on every
   * batch, forever. Removing one that is merely behind is worse: a holder more
   * than the bound behind could never catch up, so it is removed only once its
   * holder has stopped asking.
   */
  staleRemotePollWindowMs: number;
  /**
   * How long a served remote may go unpolled before its outbox is no longer
   * kept up. Its row and cursor stay, and its next poll derives what it missed.
   * Browsers slow a hidden tab to one timer a minute, so this has to be well
   * above that. 0 keeps every outbox up.
   */
  idleRemoteWindowMs: number;
  /**
   * How long a served remote may go unpolled before it is removed; 0 keeps
   * every one. A client that returns later registers again under its own id and
   * sends what it still holds, so this costs it a full catch-up, not data.
   */
  unusedRemoteRetentionMs: number;
  /** Backoff for reloading a received marker whose load failed transiently. */
  markerRetryBaseDelayMs: number;
  markerRetryMaxDelayMs: number;
  /**
   * How many inbox chunks may be inside their enqueue at once. Chunks on
   * different lanes run side by side; this bounds how many a wide poll hands
   * the queue in one turn. Not a bound on chunks awaiting their jobs: a chunk
   * deferred on a missing ancestor would hold its slot for the deferral's
   * whole time-to-live, and enough of them would keep that ancestor out.
   */
  maxConcurrentInboxChunks: number;
};

type InboxItem = { remote: Remote; syncOp: SyncOperation };

/** One inbox chunk's loads, enqueued and awaiting their jobs. */
type InboxBatchEnqueued = {
  items: InboxItem[];
  result: BatchLoadResult;
};

enum OutboxMode {
  Backfill = "backfill",
  BatchTriggered = "batch-triggered",
  /** A held document's whole history, below the peer's ack. */
  Release = "release",
}

const defaultSyncManagerConfig: SyncManagerConfig = {
  maxDeadLettersPerRemote: 100,
  maxInboxBatchSize: 32,
  maxHeldOperationsPerRemote: 10000,
  staleRemotePollWindowMs: 5 * 60_000,
  idleRemoteWindowMs: 10 * 60_000,
  unusedRemoteRetentionMs: 0,
  markerRetryBaseDelayMs: 1_000,
  markerRetryMaxDelayMs: 60_000,
  maxConcurrentInboxChunks: 8,
};

const PLAN_KEY_TO_JOB_UUID_CAP = 10000;

/** A served remote's poll time is stored at most this often, not per poll. */
const HOLDER_POLL_WRITE_INTERVAL_MS = 60_000;

/**
 * Also the wait before the first sweep: after a long outage every holder looks
 * gone until it has had time to poll.
 */
const UNUSED_REMOTE_SWEEP_INTERVAL_MS = 60 * 60_000;

/**
 * Whether a channel failure says the caller could not authenticate or could not
 * reach the remote, rather than that the remote itself is misconfigured. The
 * remote record stays on disk for these so a retry after sign-in can re-add it.
 */
function isCredentialOrNetworkError(error: unknown): boolean {
  if (isDriveAuthError(error)) {
    return true;
  }
  return (
    error instanceof GraphQLRequestError &&
    (error.category === "network" || error.category === "timeout")
  );
}

function isSessionScoped(options: RemoteOptions): boolean {
  return options.persistence === RemotePersistence.Session;
}

/**
 * A stored remote brought back up by startup(), with the inbox items that were
 * already there before its callbacks were wired -- restored from storage, or
 * pushed while the remote was reachable but unwired.
 */
type RehydratedRemote = {
  remote: Remote;
  unheard: SyncOperation[];
};

const holdKey = (documentId: string, branch: string): string =>
  `${documentId}\u0000${branch}`;

const VERSION_CACHE_CAP = 10000;

/** The versions a CREATE_DOCUMENT among `operations` fixes for the document. */
function createdVersions(
  operations: readonly OperationWithContext[],
  documentId: string,
): ProtocolVersions | undefined {
  for (const { operation, context } of operations) {
    if (
      context.documentId === documentId &&
      operation.action.type === "CREATE_DOCUMENT"
    ) {
      const input = operation.action.input as {
        protocolVersions?: ProtocolVersions;
      };
      return input.protocolVersions ?? {};
    }
  }
  return undefined;
}

/** The document type the operations for `documentId` carry. */
function documentTypeOf(
  operations: readonly OperationWithContext[],
  documentId: string,
): string | undefined {
  return operations.find(({ context }) => context.documentId === documentId)
    ?.context.documentType;
}

/** The load was refused because this very id is purged here: a drop. */
function isPurgedFailure(
  error: ErrorInfo | undefined,
  documentId: string,
): boolean {
  return (
    error?.name === "DocumentPurgedError" && error.documentId === documentId
  );
}

function carriesMarker(syncOp: SyncOperation): boolean {
  return syncOp.operations.some((op) => isPurgeMarker(op));
}

function markerIdsOf(syncOp: SyncOperation): string[] {
  return syncOp.operations
    .filter((op) => isPurgeMarker(op))
    .map((op) => op.operation.id);
}

/** Refused, or purged under another id: final, unlike an outage. */
function isRefusedMarker(error: ErrorInfo | undefined): boolean {
  return (
    error?.name === "InvalidSignatureError" ||
    error?.name === "DocumentPurgedError"
  );
}

/** A job's dependency chain through one derivation's emitted batches. */
type EmitChain = {
  lastJobByDoc: Map<string, string>;
  prevChainJobId?: string;
};

/** Where a sync operation's run of ordinals begins. */
function firstOrdinalOf(syncOp: SyncOperation): number {
  return syncOp.operations.length > 0
    ? syncOp.operations[0].context.ordinal
    : 0;
}

export class SyncManager
  implements
    ISyncManager,
    ISyncAdmin,
    ISyncInspector,
    IDeliveryTracking,
    IPurgeRefusalRecorder
{
  private readonly logger: ILogger;
  private readonly remoteStorage: ISyncRemoteStorage;
  private readonly cursorStorage: ISyncCursorStorage;
  private readonly deadLetterStorage: ISyncDeadLetterStorage;
  private readonly channelFactory: IChannelFactory;
  private readonly operationIndex: IOperationIndex;
  private readonly reactor: IReactor;
  private readonly eventBus: IEventBus;
  private readonly remotes: Map<string, Remote>;
  private readonly awaiter: JobAwaiter;
  private readonly syncAwaiter: SyncAwaiter;
  private readonly abortController = new AbortController();
  private isShutdown: boolean;
  private eventUnsubscribe?: () => void;
  private failedEventUnsubscribe?: () => void;
  private readonly batchAggregator: BatchAggregator;
  private readonly syncStatusTracker: SyncStatusTracker;
  private readonly config: SyncManagerConfig;
  private readonly connectionStateUnsubscribes: Map<string, () => void> =
    new Map();
  private readonly quarantinedDocumentIds = new Set<string>();
  // inbox items held back while their document was quarantined
  private readonly parkedByQuarantine = new WeakSet<SyncOperation>();
  private readonly purgedDocumentIds = new Set<string>();
  // Requeued dead letters whose row stays until the retry's job succeeds.
  private readonly requeuedDeadLetterIds = new Map<
    string,
    { remoteName: string; documentId: string }
  >();
  private readonly requeuesInFlight = new Set<string>();
  private readonly purges?: PurgeLookup;
  private readonly delivery?: DeliveryLookup;
  private readonly forgetDocument?: (documentId: string) => void;
  private readonly backfillAbortControllers = new Map<
    string,
    AbortController
  >();
  private readonly planKeyToJobUuid = new Map<string, string>();
  private readonly evictedOutboxFloors = new Map<string, number>();
  private readonly prunePending = new Set<string>();
  private pruneChain: Promise<void> = Promise.resolve();
  private derivingOutboxes = 0;
  private pruneDrainDeferred = false;
  private readonly removing = new Set<string>();
  // served remotes nobody polls: no outbox is derived until the holder is back
  private readonly idle = new Set<string>();
  // idle remotes whose holder is back, while what they missed is derived
  private readonly waking = new Set<string>();
  private readonly holderPollStoredAt = new Map<string, number>();
  // remotes whose last poll was heard by an earlier process, until the next one
  private readonly restoredPolls = new Map<string, number>();
  private unusedSweepTimer?: ReturnType<typeof setInterval>;
  private readonly resets = new Map<string, Promise<void>>();
  // remote name -> the rebuild queued behind its running reset
  private readonly queuedResets = new Map<string, Promise<void>>();
  private readonly lastEnqueuedJobIdByKey = new Map<string, string>();
  private readonly watermark: ISettledWatermark;
  // remote name -> ordinal its outbox is owed through
  private readonly owed = new Map<string, number>();
  // remote name -> settled ordinal its last complete derivation read through
  private readonly derivedThrough = new Map<string, number>();
  // settled ordinals at or below this have owed their collections' remotes
  private sweptThrough = 0;
  private settledUnsubscribe?: () => void;
  // lane key -> the tail of the chunks queued on it
  private readonly inboxLanes = new Map<string, Promise<void>>();
  private inboxChunksInFlight = 0;
  private readonly inboxSlotWaiters: Array<() => void> = [];
  private readonly capabilities: readonly PeerCapability[];
  private readonly manifest: PeerManifest;
  private readonly localSupport: Supports;
  private readonly legacy: Supports;
  private readonly wanted: { [protocol: string]: number } = {};
  private readonly holds: ISyncHoldStorage;
  private readonly heldKeys = new Map<string, Map<string, SyncHoldRecord>>();
  private readonly records = new Map<string, RemoteMeta>();
  private readonly versionCache = new Map<string, ProtocolVersions>();
  private readonly protocolVersionsOf: (
    documentId: string,
    branch: string,
  ) => Promise<ProtocolVersions | undefined>;
  private readonly modelRefusal: LocalPeer["modelRefusal"];
  private readonly peerUpdates = new Map<string, Promise<void>>();
  private readonly peerUnsubscribes = new Map<string, () => void>();
  // remote name -> marker op id -> the inbox item loading it
  private readonly receivedMarkers = new Map<
    string,
    Map<string, SyncOperation>
  >();
  // remote name -> applied marker op id -> its item's highest ordinal
  private readonly appliedMarkers = new Map<string, Map<string, number>>();
  private readonly markerStorage: ISyncReceivedMarkerStorage;
  private readonly refusalStorage: ISyncPurgeRefusalStorage;
  // remote name + marker id -> its storage writes, applied in order
  private readonly markerWrites = new Map<string, Promise<void>>();
  // reloaded from storage, so already stored
  private readonly restoredMarkers = new WeakSet<SyncOperation>();
  // inbox sync op id -> retry of its failed marker load
  private readonly markerRetries = new Map<
    string,
    {
      remoteName: string;
      attempt: number;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  constructor(
    logger: ILogger,
    remoteStorage: ISyncRemoteStorage,
    cursorStorage: ISyncCursorStorage,
    deadLetterStorage: ISyncDeadLetterStorage,
    channelFactory: IChannelFactory,
    operationIndex: IOperationIndex,
    reactor: IReactor,
    eventBus: IEventBus,
    driveContainerTypes: ReadonlySet<string>,
    watermark: ISettledWatermark,
    config: Partial<SyncManagerConfig> = {},
    localPeer: LocalPeer = {
      capabilities: PEER_CAPABILITIES,
      flags: resolveFeatureFlags(),
    },
    holds: ISyncHoldStorage = new InMemorySyncHoldStorage(),
    purges?: PurgeLookup,
    receivedMarkers: ISyncReceivedMarkerStorage = new InMemorySyncReceivedMarkerStorage(),
    delivery?: DeliveryLookup,
    refusals: ISyncPurgeRefusalStorage = new InMemorySyncPurgeRefusalStorage(),
  ) {
    this.markerStorage = receivedMarkers;
    this.refusalStorage = refusals;
    this.watermark = watermark;
    this.purges = purges;
    this.delivery = delivery;
    this.forgetDocument = localPeer.forgetDocument;
    this.capabilities = localPeer.capabilities;
    // A restart always moves the start time forward, which is all ordering needs.
    this.manifest = localPeerManifest(
      localPeer.capabilities,
      localPeer.flags,
      localPeer.appKey,
      localPeer.sequence ?? Date.now(),
    );
    this.localSupport = localSupports(localPeer.capabilities, localPeer.flags);
    this.legacy = legacySupports(localPeer.capabilities);
    for (const capability of localPeer.capabilities) {
      if (capability.kind !== "protocol") continue;
      // Only purged documents carry it; no new document takes it.
      if (capability.name === DOCUMENT_PURGE_PROTOCOL) continue;
      const supported = capability.supported(localPeer.flags);
      const wanted =
        capability.preferred?.(localPeer.flags) ??
        (supported.length > 0 ? Math.max(...supported) : undefined);
      if (wanted !== undefined) this.wanted[capability.name] = wanted;
    }
    this.holds = holds;
    this.modelRefusal = localPeer.modelRefusal;
    this.protocolVersionsOf =
      localPeer.protocolVersionsOf ??
      ((documentId, branch) => this.indexedVersions(documentId, branch));
    this.logger = logger;
    this.remoteStorage = remoteStorage;
    this.cursorStorage = cursorStorage;
    this.deadLetterStorage = deadLetterStorage;
    this.channelFactory = channelFactory;
    this.operationIndex = operationIndex;
    this.reactor = reactor;
    this.eventBus = eventBus;
    this.config = { ...defaultSyncManagerConfig, ...config };
    this.remotes = new Map();
    this.awaiter = new JobAwaiter(eventBus, (jobId, signal) =>
      reactor.getJobStatus(jobId, signal),
    );
    this.syncAwaiter = new SyncAwaiter(eventBus);
    this.isShutdown = false;
    this.batchAggregator = new BatchAggregator(
      logger,
      driveContainerTypes,
      (batch) => this.processCompleteBatch(batch),
      () => this.deriveSettled(),
    );
    this.syncStatusTracker = new SyncStatusTracker();
  }

  async startup(): Promise<void> {
    if (this.isShutdown) {
      throw new Error("SyncManager is already shutdown and cannot be started");
    }

    // Purged first: their dead letters and holds go with them, so loading
    // those before would keep a quarantine nothing can lift.
    const remoteRecords: RemoteRecord[] = [];
    for (const record of await this.remoteStorage.list()) {
      if (isSessionScoped(record.options)) {
        await this.purgeSessionRemote(record.name);
        continue;
      }
      remoteRecords.push(record);
    }

    try {
      const quarantinedIds =
        await this.deadLetterStorage.listQuarantinedDocumentIds();
      for (const id of quarantinedIds) {
        this.quarantinedDocumentIds.add(id);
      }
    } catch (error) {
      this.logger.error(
        "Failed to load quarantined document IDs (@error)",
        error instanceof Error ? error.message : String(error),
      );
    }

    try {
      for (const id of (await this.purges?.listPurged()) ?? []) {
        this.purgedDocumentIds.add(id);
      }
    } catch (error) {
      this.logger.error(
        "Failed to load purged document IDs (@error)",
        error instanceof Error ? error.message : String(error),
      );
    }

    try {
      for (const hold of await this.holds.list()) {
        this.heldFor(hold.remoteName).set(
          holdKey(hold.documentId, hold.branch),
          hold,
        );
      }
    } catch (error) {
      this.logger.error(
        "Failed to load sync holds (@error)",
        error instanceof Error ? error.message : String(error),
      );
    }

    const head = await this.watermarkHead();
    this.sweptThrough = Math.max(this.sweptThrough, head);

    for (const record of remoteRecords) {
      // Building the channel and wiring it up is guarded as a whole: a factory
      // that rejects this record's config (or a wiring step that throws) must
      // degrade THIS remote, never the boot. A reactor whose sync module cannot
      // start is a reactor that cannot be repaired from.
      let rehydrated: RehydratedRemote;
      try {
        rehydrated = await this.rehydrateRemote(record, head);
      } catch (error) {
        await this.degradeRemoteAfterFailedRehydration(record, error);
        continue;
      }
      const remote = rehydrated.remote;
      const channel = remote.channel;
      const unheard = rehydrated.unheard;

      try {
        await channel.init();
      } catch (error) {
        this.logger.error(
          "Error initializing channel for remote (@name, @error)",
          record.name,
          error instanceof Error ? error.message : String(error),
        );
        await this.dropRemoteAfterFailedInit(remote, false);
        continue;
      }
      if (unheard.length > 0) this.handleInboxAdded(remote, unheard);
      await this.peerUpdates.get(record.name);

      // backfill channels asynchronously -- don't block startup
      const outboxAckOrdinal = remote.channel.outbox.ackOrdinal;
      if (this.isIdle(remote)) {
        this.idle.add(record.name);
        this.owed.delete(record.name);
      } else if (outboxAckOrdinal > 0) {
        const backfillController = new AbortController();
        this.backfillAbortControllers.set(record.name, backfillController);
        void this.updateOutbox(
          remote,
          outboxAckOrdinal,
          OutboxMode.Backfill,
          backfillController.signal,
        )
          .catch((error) => {
            if (backfillController.signal.aborted) return;
            this.logger.error(
              "Backfill failed for remote @RemoteName: @Error",
              remote.meta.name,
              error instanceof Error ? error : new Error(String(error)),
            );
          })
          .finally(() => {
            this.backfillAbortControllers.delete(record.name);
            void this.drainPrunes();
          });
      }
    }

    this.settledUnsubscribe = this.watermark.onAdvance(
      () => void this.batchAggregator.enqueueSettled(),
    );

    this.eventUnsubscribe = this.eventBus.subscribe<JobWriteReadyEvent>(
      ReactorEventTypes.JOB_WRITE_READY,
      async (_type, event) => this.batchAggregator.enqueueWriteReady(event),
    );

    this.failedEventUnsubscribe = this.eventBus.subscribe<JobFailedEvent>(
      ReactorEventTypes.JOB_FAILED,
      async (_type, event) => this.batchAggregator.handleJobFailed(event),
    );

    if (this.config.unusedRemoteRetentionMs > 0) {
      const timer = setInterval(() => {
        void this.removeUnusedRemotes();
      }, UNUSED_REMOTE_SWEEP_INTERVAL_MS);
      if (typeof timer === "object" && "unref" in timer) timer.unref();
      this.unusedSweepTimer = timer;
    }
  }

  shutdown(): ShutdownStatus {
    this.isShutdown = true;
    clearInterval(this.unusedSweepTimer);
    this.abortController.abort();
    for (const controller of this.backfillAbortControllers.values()) {
      controller.abort();
    }
    this.backfillAbortControllers.clear();
    this.planKeyToJobUuid.clear();
    this.lastEnqueuedJobIdByKey.clear();
    this.inboxLanes.clear();
    // Released rather than abandoned, or their lanes stay pending for good.
    for (const waiter of this.inboxSlotWaiters.splice(0)) waiter();
    this.prunePending.clear();
    this.pruneDrainDeferred = false;
    this.batchAggregator.clear();
    this.owed.clear();
    for (const retry of this.markerRetries.values()) clearTimeout(retry.timer);
    this.markerRetries.clear();
    this.settledUnsubscribe?.();
    this.settledUnsubscribe = undefined;

    if (this.eventUnsubscribe) {
      this.eventUnsubscribe();
      this.eventUnsubscribe = undefined;
    }

    if (this.failedEventUnsubscribe) {
      this.failedEventUnsubscribe();
      this.failedEventUnsubscribe = undefined;
    }

    this.awaiter.shutdown();
    this.syncAwaiter.shutdown();
    this.syncStatusTracker.clear();

    for (const unsub of this.connectionStateUnsubscribes.values()) {
      unsub();
    }
    this.connectionStateUnsubscribes.clear();
    for (const unsub of this.peerUnsubscribes.values()) {
      unsub();
    }
    this.peerUnsubscribes.clear();
    this.peerUpdates.clear();

    const promises: Promise<void>[] = [];
    for (const remote of this.remotes.values()) {
      promises.push(remote.channel.shutdown());
    }

    this.remotes.clear();

    return {
      isShutdown: true,
      completed: Promise.all(promises).then(() => undefined),
    };
  }

  getByName(name: string): Remote {
    const remote = this.remotes.get(name);
    if (!remote) {
      throw new Error(`Remote with name '${name}' does not exist`);
    }
    return remote;
  }

  getById(id: string): Remote {
    for (const remote of this.remotes.values()) {
      if (remote.meta.id === id) {
        return remote;
      }
    }
    throw new Error(`Remote with id '${id}' does not exist`);
  }

  async bindRemote(id: string, boundAddress: string): Promise<void> {
    const remote = this.getById(id);
    const bound = remote.meta.options.boundAddress;

    if (bound === boundAddress) {
      return;
    }

    if (bound !== undefined) {
      throw new Error(
        `Remote with id '${id}' is already bound to another address`,
      );
    }

    remote.meta.options = { ...remote.meta.options, boundAddress };

    await this.remoteStorage.upsert(this.recordOf(remote.meta));
  }

  localManifest(): PeerManifest {
    return this.manifest;
  }

  async setPeerManifest(
    id: string,
    manifest: PeerManifest | null,
  ): Promise<void> {
    await this.queuePeerManifest(this.getById(id), manifest);
  }

  /** Applied in arrival order per remote; the handshake awaits the tail. */
  private queuePeerManifest(
    remote: Remote,
    manifest: PeerManifest | null,
    undelivered?: readonly SyncOperation[],
  ): Promise<void> {
    const name = remote.meta.name;
    const next = (this.peerUpdates.get(name) ?? Promise.resolve()).then(() =>
      this.applyPeerManifest(remote, manifest, undelivered),
    );
    const settled = next.catch((error: unknown) => {
      this.logger.error(
        "Failed to record the peer manifest of @name: @error",
        name,
        error instanceof Error ? error.message : String(error),
      );
    });
    this.peerUpdates.set(name, settled);
    return next;
  }

  private async applyPeerManifest(
    remote: Remote,
    manifest: PeerManifest | null,
    undelivered?: readonly SyncOperation[],
  ): Promise<void> {
    const name = remote.meta.name;
    if (this.remotes.get(name) !== remote || this.removing.has(name)) {
      return;
    }
    const known = remote.meta.peer;
    if (isOlderManifest(manifest, known?.manifest)) {
      return;
    }
    if (
      known !== undefined &&
      (known.manifest?.revision ?? null) === (manifest?.revision ?? null)
    ) {
      // A release interrupted before its hold was removed is retried here.
      if (this.heldKeys.get(name)?.size) {
        await this.releaseSupported(remote);
      }
      return;
    }
    remote.meta.peer = { manifest, receivedAtUtcMs: Date.now() };
    await this.remoteStorage.upsert(this.recordOf(remote.meta));
    await this.holdUnsupported(remote, undelivered);
    await this.releaseSupported(remote);
  }

  async listHolds(
    filter: { remoteName?: string; documentId?: string } = {},
  ): Promise<SyncHold[]> {
    const records = await this.holds.list(filter);
    return records.map((record) => ({
      remoteName: record.remoteName,
      documentId: record.documentId,
      branch: record.branch,
      reason: {
        protocol: record.protocol,
        version: record.version,
        peerSupports:
          this.agreement().peer(record.remoteName).protocols[record.protocol] ??
          [],
      },
      heldAtUtcMs: record.heldAtUtcMs,
    }));
  }

  async pendingDelivery(
    documentId: string,
    ordinal: number,
  ): Promise<PendingDelivery[]> {
    if (!this.delivery) {
      throw new Error("Delivery tracking needs a delivery lookup");
    }
    return pendingDelivery(
      {
        remotes: [...this.remotes.values()].filter(
          (remote) => !this.removing.has(remote.meta.name),
        ),
        cursors: this.cursorStorage,
        holds: this.holds,
        lookup: this.delivery,
      },
      documentId,
      ordinal,
    );
  }

  recordPurgeRefusal(refusal: SyncPurgeRefusedEvent): Promise<void> {
    return this.persistRefusals([refusal]);
  }

  async recordPolledMarkerRefusals(
    remoteName: string,
    refusals: readonly PolledMarkerRefusal[],
  ): Promise<void> {
    const remote = this.getByName(remoteName);
    const tombstoned = refusals
      .slice(0, MAX_POLLED_REFUSALS)
      .filter((refusal) => this.purgedDocumentIds.has(refusal.documentId));
    if (tombstoned.length === 0) return;
    const collections = await this.operationIndex.getCollectionsForDocuments([
      ...new Set(tombstoned.map((refusal) => refusal.documentId)),
    ]);
    const key = remote.meta.collectionId.key;
    const owed = new Map<string, SyncPurgeRefusedEvent>();
    for (const refusal of tombstoned) {
      if (!collections[refusal.documentId]?.includes(key)) continue;
      owed.set(`${refusal.documentId}\u0000${refusal.branch}`, {
        remoteName,
        documentId: refusal.documentId,
        branch: refusal.branch,
        errorMessage: `Marker refused by ${remoteName}`,
      });
    }
    await this.persistRefusals([...owed.values()]);
  }

  private async persistRefusals(
    refusals: readonly SyncPurgeRefusedEvent[],
  ): Promise<void> {
    if (refusals.length === 0) return;
    const refusedAtUtcMs = Date.now();
    await this.refusalStorage.record(
      refusals.map((refusal) => ({
        remoteName: refusal.remoteName,
        documentId: refusal.documentId,
        branch: refusal.branch,
        refusedAtUtcMs,
      })),
    );
    for (const refusal of refusals) {
      await this.eventBus
        .emit(SyncEventTypes.PURGE_REFUSED, refusal)
        .catch(() => {});
    }
  }

  agreement(): IPeerAgreement {
    return createPeerAgreement(
      { local: this.manifest, legacy: this.legacy, wanted: this.wanted },
      [...this.records.values()],
    );
  }

  private heldFor(remoteName: string): Map<string, SyncHoldRecord> {
    let held = this.heldKeys.get(remoteName);
    if (!held) {
      held = new Map();
      this.heldKeys.set(remoteName, held);
    }
    return held;
  }

  /** Once per id: a second pass would drop the holds its marker earned. */
  private tombstone(documentId: string): void {
    if (this.purgedDocumentIds.has(documentId)) return;
    this.purgedDocumentIds.add(documentId);
    this.quarantinedDocumentIds.delete(documentId);
    const prefix = holdKey(documentId, "");
    for (const key of [...this.versionCache.keys()]) {
      if (key.startsWith(prefix)) this.versionCache.delete(key);
    }
    this.forgetDocument?.(documentId);
    for (const held of this.heldKeys.values()) {
      for (const [key, record] of [...held]) {
        if (record.documentId === documentId) held.delete(key);
      }
    }
    for (const remote of this.remotes.values()) {
      // Sent or in flight too: a lost response or a push retry would resend it.
      const stale = remote.channel.outbox.items.filter(
        (item) =>
          item.documentId === documentId &&
          item.status < SyncOperationStatus.Applied &&
          !carriesMarker(item),
      );
      // Applied, so a served cursor is not pinned below what is gone.
      for (const item of stale) item.executed();
      if (stale.length > 0) remote.channel.outbox.remove(...stale);
      const dead = remote.channel.deadLetter.items.filter(
        (item) => item.documentId === documentId,
      );
      if (dead.length > 0) remote.channel.deadLetter.remove(...dead);
      // Parked items would otherwise hold the inbox cursor for good.
      const parked = remote.channel.inbox.items.filter(
        (item) =>
          item.documentId === documentId && this.parkedByQuarantine.has(item),
      );
      for (const item of parked) {
        this.parkedByQuarantine.delete(item);
        item.executed();
      }
      if (parked.length > 0) remote.channel.inbox.remove(...parked);
    }
  }

  private async forgetRemote(name: string): Promise<void> {
    this.records.delete(name);
    this.heldKeys.delete(name);
    // A reset keeps them: the retry's job outlives the channel it came from.
    for (const [id, pending] of [...this.requeuedDeadLetterIds]) {
      if (pending.remoteName === name) this.requeuedDeadLetterIds.delete(id);
    }
    await this.holds.removeRemote(name);
    await Promise.allSettled(this.markerWritesOf([name]));
    await this.markerStorage.removeRemote(name);
  }

  private peerSupportsOf(remote: Remote): Supports {
    return peerSupports(remote.meta.peer?.manifest ?? null, this.capabilities);
  }

  /** Cached once found: a document's versions change only by a purge. */
  private async versionsOf(
    documentId: string,
    branch: string,
  ): Promise<ProtocolVersions | undefined> {
    if (this.purgedDocumentIds.has(documentId)) {
      return purgedProtocolVersions();
    }
    const key = holdKey(documentId, branch);
    const cached = this.versionCache.get(key);
    if (cached) return cached;
    let versions: ProtocolVersions | undefined;
    try {
      versions = await this.protocolVersionsOf(documentId, branch);
    } catch {
      versions = undefined;
    }
    if (versions) {
      if (this.versionCache.size >= VERSION_CACHE_CAP) {
        const oldest = this.versionCache.keys().next().value;
        if (oldest !== undefined) this.versionCache.delete(oldest);
      }
      this.versionCache.set(key, versions);
    }
    return versions;
  }

  /** The fallback without a meta cache: the document's indexed creation. */
  private async indexedVersions(
    documentId: string,
    branch: string,
  ): Promise<ProtocolVersions | undefined> {
    const page = await this.operationIndex.get(
      documentId,
      { branch, scopes: ["document"] },
      { cursor: "0", limit: 10 },
    );
    return createdVersions(
      page.results.map((entry) => toOperationWithContext(entry)),
      documentId,
    );
  }

  private async hold(
    remote: Remote,
    documentId: string,
    branch: string,
    reason: HoldReason,
  ): Promise<void> {
    const held = this.heldFor(remote.meta.name);
    const key = holdKey(documentId, branch);
    if (held.has(key)) return;
    this.logger.info(
      "Holding @documentId from @remote: it runs @protocol @version, the peer supports @peerSupports",
      documentId,
      remote.meta.name,
      reason.protocol,
      reason.version,
      reason.peerSupports.length > 0 ? reason.peerSupports.join(", ") : "none",
    );
    const record: SyncHoldRecord = {
      remoteName: remote.meta.name,
      documentId,
      branch,
      protocol: reason.protocol,
      version: reason.version,
      heldAtUtcMs: Date.now(),
    };
    held.set(key, record);
    try {
      await this.holds.upsert(record);
    } catch (error) {
      if (DocumentPurgedError.isError(error)) {
        held.delete(key);
        this.tombstone(documentId);
        return;
      }
      this.logger.error(
        "Failed to persist a sync hold (@remote, @documentId): @error",
        remote.meta.name,
        documentId,
        error instanceof Error ? error.message : String(error),
      );
    }
    void this.eventBus
      .emit(SyncEventTypes.SYNC_HELD, {
        remoteName: remote.meta.name,
        documentId,
        branch,
        reason,
      } satisfies SyncHeldEvent)
      .catch(() => {});
  }

  /** Narrowed: unsent outbox items for documents the peer cannot run. */
  private async holdUnsupported(
    remote: Remote,
    undelivered: readonly SyncOperation[] = [],
  ): Promise<void> {
    const support = this.peerSupportsOf(remote);
    if (coversLocal(support, this.localSupport, this.capabilities)) return;
    const verdicts = new Map<string, HoldReason | null>();
    const held: SyncOperation[] = [];
    const unsent = new Set(undelivered);
    for (const item of remote.channel.outbox.items) {
      if (
        (item.status !== SyncOperationStatus.Unknown ||
          item.emittedCount > 0) &&
        !unsent.has(item)
      ) {
        continue;
      }
      const key = holdKey(item.documentId, item.branch);
      let reason = verdicts.get(key);
      if (reason === undefined) {
        const versions =
          createdVersions(item.operations, item.documentId) ??
          (await this.versionsOf(item.documentId, item.branch));
        reason =
          (versions && holdReason(support, versions, this.capabilities)) ??
          null;
        verdicts.set(key, reason);
      }
      if (reason) {
        held.push(item);
        await this.hold(remote, item.documentId, item.branch, reason);
      }
    }
    if (held.length > 0) {
      remote.channel.outbox.remove(...held);
    }
  }

  /** Widened: held documents the peer can now run go out whole. */
  private async releaseSupported(remote: Remote): Promise<void> {
    const held = this.heldKeys.get(remote.meta.name);
    if (!held?.size) return;
    const support = this.peerSupportsOf(remote);
    for (const [key, record] of [...held]) {
      const versions = await this.versionsOf(record.documentId, record.branch);
      if (versions && holdReason(support, versions, this.capabilities)) {
        continue;
      }
      held.delete(key);
      await this.backfillDocument(remote, record.documentId, record.branch);
      await this.holds.remove(
        record.remoteName,
        record.documentId,
        record.branch,
      );
      void this.eventBus
        .emit(SyncEventTypes.SYNC_RELEASED, {
          remoteName: record.remoteName,
          documentId: record.documentId,
          branch: record.branch,
        } satisfies SyncReleasedEvent)
        .catch(() => {});
    }
  }

  /**
   * Queues a released document's whole history. The peer never received it
   * from this remote, so sinceTimestampUtcMs does not apply; the receiver
   * dedups by action id.
   */
  private async backfillDocument(
    remote: Remote,
    documentId: string,
    branch: string,
  ): Promise<void> {
    const entries = [];
    let page = await this.operationIndex.get(
      documentId,
      { branch },
      undefined,
      this.abortController.signal,
    );
    for (;;) {
      entries.push(...page.results);
      if (!page.next) break;
      page = await page.next();
    }
    let operations = entries
      .filter((entry) => entry.sourceRemote !== remote.meta.name)
      .map((entry) => toOperationWithContext(entry));
    operations = filterForRemote(operations, remote.meta.filter);
    if (operations.length === 0) return;
    operations.sort((a, b) => {
      if (a.context.scope !== b.context.scope) {
        if (a.context.scope === "document") return -1;
        if (b.context.scope === "document") return 1;
        return a.context.scope < b.context.scope ? -1 : 1;
      }
      return a.context.ordinal - b.context.ordinal;
    });
    this.emitBatches(remote, operations, OutboxMode.Release, {
      lastJobByDoc: new Map(),
    });
  }

  /** A peer that announced support refused the document: hold it from that peer. */
  private async holdRefused(
    remote: Remote,
    syncOp: SyncOperation,
  ): Promise<void> {
    const versions =
      (await this.versionsOf(syncOp.documentId, syncOp.branch)) ?? {};
    const support = this.peerSupportsOf(remote);
    const protocols = this.capabilities.filter(
      (capability) =>
        capability.kind === "protocol" &&
        versions[capability.name] !== undefined,
    );
    const capability =
      protocols.find(
        (candidate) => !candidate.baseline.includes(versions[candidate.name]),
      ) ?? protocols.at(0);
    const protocol = capability?.name ?? "unknown";
    await this.hold(remote, syncOp.documentId, syncOp.branch, {
      protocol,
      version: versions[protocol] ?? 0,
      peerSupports: support.protocols[protocol] ?? [],
    });
  }

  /**
   * Refuses, before load, what this reactor cannot run and what the sending
   * peer does not announce. Neither quarantines the document.
   */
  private async refuseOnReceipt(
    remote: Remote,
    syncOps: readonly SyncOperation[],
  ): Promise<Set<SyncOperation>> {
    // A manifest the channel heard before handing these over is applied first.
    await this.peerUpdates.get(remote.meta.name);
    const peer = this.peerSupportsOf(remote);
    const refused = new Set<SyncOperation>();
    for (const syncOp of syncOps) {
      // A marker runs no reducer, so neither side's versions bear on it.
      if (carriesMarker(syncOp)) continue;
      const versions =
        createdVersions(syncOp.operations, syncOp.documentId) ??
        (await this.versionsOf(syncOp.documentId, syncOp.branch));
      if (versions && this.refuse(remote, syncOp, versions, peer)) {
        refused.add(syncOp);
      }
    }
    return refused;
  }

  /** Dead-letters a refused sync operation. */
  private refuse(
    remote: Remote,
    syncOp: SyncOperation,
    versions: ProtocolVersions,
    peer: Supports,
  ): boolean {
    let message: string;
    let errorType: SyncOperationErrorType;
    const local = holdReason(this.localSupport, versions, this.capabilities);
    const documentType = documentTypeOf(syncOp.operations, syncOp.documentId);
    const model =
      local || documentType === undefined
        ? undefined
        : this.modelRefusal?.(documentType, versions);
    if (local) {
      errorType = "UNSUPPORTED_PROTOCOL";
      message = `Document ${syncOp.documentId} requires ${local.protocol} ${local.version}, which this reactor does not support`;
    } else if (model) {
      errorType = "UNSUPPORTED_PROTOCOL";
      message = `Document ${syncOp.documentId} requires ${model.protocol} ${model.version}, which this reactor cannot run for ${documentType}`;
    } else {
      const reason = holdReason(peer, versions, this.capabilities);
      if (!reason) return false;
      errorType = "PEER_PROTOCOL_UNSUPPORTED";
      message = `Remote ${remote.meta.name} wrote into document ${syncOp.documentId} at ${reason.protocol} ${reason.version}, which its peer does not announce`;
    }

    syncOp.failed(
      new ChannelError(ChannelErrorSource.Inbox, new Error(message), errorType),
    );
    remote.channel.deadLetter.add(syncOp);
    remote.channel.inbox.remove(syncOp);
    return true;
  }

  /** Whether anything could be held from this remote; synchronous when not. */
  private gates(remote: Remote): boolean {
    return (
      (this.heldKeys.get(remote.meta.name)?.size ?? 0) > 0 ||
      !coversLocal(
        this.peerSupportsOf(remote),
        this.localSupport,
        this.capabilities,
      )
    );
  }

  /** Drops rows of documents the remote's peer cannot run, recording holds. */
  private async gateOutbound(
    remote: Remote,
    operations: OperationWithContext[],
  ): Promise<OperationWithContext[]> {
    if (operations.length === 0) return operations;
    const held = this.heldKeys.get(remote.meta.name);
    const support = this.peerSupportsOf(remote);

    const verdicts = new Map<string, boolean>();
    const kept: OperationWithContext[] = [];
    for (const entry of operations) {
      const { documentId, branch } = entry.context;
      const key = holdKey(documentId, branch);
      let isHeld = verdicts.get(key);
      if (isHeld === undefined) {
        isHeld = held?.has(key) ?? false;
        if (!isHeld) {
          const versions =
            createdVersions(operations, documentId) ??
            (await this.versionsOf(documentId, branch));
          const reason =
            versions && holdReason(support, versions, this.capabilities);
          if (reason) {
            await this.hold(remote, documentId, branch, reason);
            isHeld = true;
          }
        }
        verdicts.set(key, isHeld);
      }
      if (!isHeld) kept.push(entry);
    }
    return kept;
  }

  /** A previous session's transport is gone, so its remote and rows go too. */
  private async purgeSessionRemote(name: string): Promise<void> {
    try {
      await this.remoteStorage.remove(name);
      await this.cursorStorage.remove(name);
      await this.forgetRemote(name);
    } catch (error) {
      this.logger.error(
        "Error removing a previous session's remote at startup (@name, @error)",
        name,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  private recordOf(meta: RemoteMeta): RemoteRecord {
    return {
      id: meta.id,
      name: meta.name,
      collectionId: meta.collectionId,
      channelConfig: meta.channelConfig,
      filter: meta.filter,
      options: meta.options,
      status: {
        push: createIdleHealth(),
        pull: createIdleHealth(),
      },
      peer: meta.peer,
    };
  }

  async add(
    name: string,
    collectionId: DriveCollectionId,
    channelConfig: ChannelConfig,
    filter: RemoteFilter = { documentId: [], scope: [], branch: "" },
    options: RemoteOptions = { sinceTimestampUtcMs: "0" },
    id?: string,
    peer?: PeerManifest | null,
  ): Promise<Remote> {
    if (this.isShutdown) {
      throw new Error("SyncManager is shutdown and cannot add remotes");
    }

    if (this.remotes.has(name)) {
      throw new Error(`Remote with name '${name}' already exists`);
    }

    this.logger.debug(
      "Adding remote (@name, @collectionId, @channelConfig, @filter, @options, @id)",
      name,
      collectionId.key,
      channelConfig,
      filter,
      options,
      id,
    );

    const remoteId = id ?? crypto.randomUUID();

    // Written before the first backfill, so its derivation is already gated.
    const meta: RemoteMeta = {
      id: remoteId,
      name,
      collectionId,
      channelConfig,
      filter,
      options,
      peer:
        peer === undefined
          ? undefined
          : { manifest: peer, receivedAtUtcMs: Date.now() },
    };

    // The factory validates the config, so it runs BEFORE the record is
    // persisted: a config the factory rejects must not leave a durable remote
    // behind that every later startup would then try (and fail) to rehydrate.
    const channel = this.channelFactory.instance(
      remoteId,
      name,
      channelConfig,
      this.cursorStorage,
      collectionId,
      filter,
      this.operationIndex,
      options,
    );

    await this.remoteStorage.upsert(this.recordOf(meta));

    const remote: Remote = { meta, channel };

    this.remotes.set(name, remote);
    this.records.set(name, meta);
    const unheard = await this.wireRemote(remote);

    try {
      await channel.init();
    } catch (error) {
      // Only a failure that says the remote itself is unusable may drop its
      // record. A refused credential or an unreachable host says nothing about
      // the configuration, so the record stays and a retry after sign-in can
      // re-add it.
      await this.dropRemoteAfterFailedInit(
        remote,
        !isCredentialOrNetworkError(error),
      );

      throw error;
    }

    await this.activateRemote(remote, unheard, 0);
    return remote;
  }

  triggerPull(name: string): void {
    const remote = this.remotes.get(name);
    if (!remote) {
      throw new Error(`Remote with name '${name}' does not exist`);
    }
    remote.channel.triggerPull();
  }

  async remove(name: string): Promise<void> {
    const remote = this.remotes.get(name);
    if (!remote) {
      throw new Error(`Remote with name '${name}' does not exist`);
    }
    if (this.resets.has(name) || this.queuedResets.has(name)) {
      throw new Error(`Remote with name '${name}' is being reset`);
    }

    // The channel shuts down and the rows go several awaits before the map
    // entry does, and a batch landing in that gap would otherwise pick this
    // remote up and derive into mailboxes that are already being torn down.
    this.removing.add(name);
    this.owed.delete(name);
    this.derivedThrough.delete(name);
    try {
      await this.teardownRemoteResources(remote);

      // delete the remote's data
      await this.remoteStorage.remove(name);
      await this.cursorStorage.remove(name);
      await this.forgetRemote(name);
    } finally {
      // Released last: while the slot is held, a concurrent add of the same
      // name is refused, so it cannot race the storage deletes above. The
      // finally still guarantees the slot is freed if one of them throws.
      this.remotes.delete(name);
      this.removing.delete(name);
    }
  }

  /**
   * Rebuilds one stored remote's channel and wires it up, short of init().
   *
   * Everything here can throw -- the factory rejects an unusable config, the
   * dead-letter and marker reads touch storage -- so startup() calls it inside
   * a guard and degrades just this remote when it does. Nothing is left half
   * registered on the throwing path that {@link degradeRemoteAfterFailedRehydration}
   * does not then clear.
   */
  private async rehydrateRemote(
    record: RemoteRecord,
    head: number,
  ): Promise<RehydratedRemote> {
    const channel = this.channelFactory.instance(
      record.id,
      record.name,
      record.channelConfig,
      this.cursorStorage,
      record.collectionId,
      record.filter,
      this.operationIndex,
      record.options,
    );

    const remote: Remote = {
      meta: {
        id: record.id,
        name: record.name,
        collectionId: record.collectionId,
        channelConfig: record.channelConfig,
        filter: record.filter,
        options: record.options,
        peer: record.peer,
      },
      channel,
    };

    if (record.lastPolledAtUtcMs !== undefined) {
      channel.restoreHolderPoll?.(record.lastPolledAtUtcMs);
      this.holderPollStoredAt.set(record.name, record.lastPolledAtUtcMs);
      this.restoredPolls.set(record.name, Date.now());
    }

    this.remotes.set(record.name, remote);
    this.owe(record.name, head);
    this.records.set(record.name, remote.meta);
    await this.loadDeadLetters(remote);
    await this.restoreReceivedMarkers(remote);
    const unheard = [...remote.channel.inbox.items];
    this.wireChannelCallbacks(remote);
    return { remote, unheard };
  }

  /**
   * Records a stored remote startup() could not bring up and moves on.
   *
   * Classified exactly as a failed init is: a credential or network failure
   * says nothing about the configuration, so the row stays and a retry after
   * sign-in can re-add it; anything else -- a factory with no scheme for this
   * config, a transport this session cannot resolve -- says the record itself
   * is unusable, so it is dropped rather than left to fail every boot. Either
   * way the boot carries on without it.
   */
  private async degradeRemoteAfterFailedRehydration(
    record: RemoteRecord,
    error: unknown,
  ): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error(
      "Error rehydrating stored remote at startup (@name, @error)",
      record.name,
      message,
    );

    const recordKept = isCredentialOrNetworkError(error);

    this.remotes.delete(record.name);
    this.owed.delete(record.name);
    this.derivedThrough.delete(record.name);
    this.connectionStateUnsubscribes.get(record.name)?.();
    this.connectionStateUnsubscribes.delete(record.name);

    if (recordKept) {
      return;
    }

    try {
      await this.remoteStorage.remove(record.name);
    } catch (removeError) {
      this.logger.error(
        "Error removing unusable remote record at startup (@name, @error)",
        record.name,
        removeError instanceof Error
          ? removeError.message
          : String(removeError),
      );
    }

    try {
      await this.forgetRemote(record.name);
    } catch (forgetError) {
      this.logger.error(
        "Error forgetting unusable remote at startup (@name, @error)",
        record.name,
        forgetError instanceof Error
          ? forgetError.message
          : String(forgetError),
      );
    }
  }

  /**
   * Drops a remote whose channel.init() rejected, optionally removing its
   * stored record. Ordered like remove(): the registry slot is released last,
   * so a concurrent add of the same name cannot slip in and have its record
   * deleted by the removal below. A failure to tear down must not replace the
   * init error the caller has to classify.
   */
  private async dropRemoteAfterFailedInit(
    remote: Remote,
    removeStorageRecord: boolean,
  ): Promise<void> {
    const name = remote.meta.name;
    // Same guard remove() takes: the remote is registered before init() runs,
    // so a batch could derive into mailboxes this teardown is closing.
    this.removing.add(name);
    try {
      await this.teardownRemoteResources(remote);
      if (removeStorageRecord) {
        await this.remoteStorage.remove(name);
        await this.forgetRemote(name);
      }
    } catch (error) {
      this.logger.error(
        "Error tearing down remote after failed init (@name, @error)",
        name,
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      this.remotes.delete(name);
      this.removing.delete(name);
    }
  }

  /**
   * Releases everything wiring a remote up holds: the in-flight backfill, the
   * channel, the status tracker entry and the connection-state subscription.
   * The registry slot is deliberately NOT released here -- the caller holds it
   * until any storage removal has finished, so a concurrent add of the same
   * name is refused for the whole teardown.
   */
  private async teardownRemoteResources(remote: Remote): Promise<void> {
    const name = remote.meta.name;

    const backfillController = this.backfillAbortControllers.get(name);
    if (backfillController) {
      backfillController.abort();
      this.backfillAbortControllers.delete(name);
    }
    // A parked requeue has no job to outlive the channel; its row reloads.
    for (const [id, pending] of [...this.requeuedDeadLetterIds]) {
      if (pending.remoteName !== name) continue;
      const item = remote.channel.inbox.get(id);
      if (item && this.parkedByQuarantine.has(item)) {
        this.requeuedDeadLetterIds.delete(id);
      }
    }

    try {
      await remote.channel.shutdown();
    } finally {
      this.syncStatusTracker.untrackRemote(name);
      const unsub = this.connectionStateUnsubscribes.get(name);
      if (unsub) {
        unsub();
        this.connectionStateUnsubscribes.delete(name);
      }
      this.evictedOutboxFloors.delete(name);
      this.derivedThrough.delete(name);
      this.idle.delete(name);
      this.waking.delete(name);
      this.holderPollStoredAt.delete(name);
      this.restoredPolls.delete(name);
      this.prunePending.delete(name);
      this.receivedMarkers.delete(name);
      this.appliedMarkers.delete(name);
      for (const [id, retry] of [...this.markerRetries]) {
        if (retry.remoteName !== name) continue;
        clearTimeout(retry.timer);
        this.markerRetries.delete(id);
      }
      this.peerUnsubscribes.get(name)?.();
      this.peerUnsubscribes.delete(name);
      this.peerUpdates.delete(name);
    }
  }

  list(): Remote[] {
    return Array.from(this.remotes.values());
  }

  async inspectRemote(remoteName: string): Promise<RemoteSyncInspection> {
    const remote = this.getByName(remoteName);
    return this.inspectionOf(remote);
  }

  async inspectRemotes(): Promise<RemoteSyncInspection[]> {
    const out: RemoteSyncInspection[] = [];
    for (const remote of [...this.remotes.values()]) {
      out.push(await this.inspectionOf(remote));
    }
    return out;
  }

  async listDeadLetters(
    remoteName: string,
    cursor?: string,
    limit?: number,
  ): Promise<DeadLetterPage> {
    this.getByName(remoteName);
    if (
      cursor &&
      !(/^\d+$/.test(cursor) && Number.isSafeInteger(Number(cursor)))
    ) {
      throw new InvalidDeadLetterCursorError(cursor);
    }
    const max = this.config.maxDeadLettersPerRemote;
    const page = await this.deadLetterStorage.list(remoteName, {
      cursor: cursor || "0",
      limit:
        limit === undefined || !Number.isFinite(limit)
          ? max
          : Math.min(Math.max(Math.trunc(limit), 1), max),
    });
    return { remoteName, results: page.results, nextCursor: page.nextCursor };
  }

  private async inspectionOf(remote: Remote): Promise<RemoteSyncInspection> {
    const cursors = await this.cursorStorage.list(remote.meta.name);
    const cursorInfo = (
      cursorType: "inbox" | "outbox",
      mailbox: IMailbox,
    ): RemoteCursorInfo => {
      const stored = cursors.find((c) => c.cursorType === cursorType);
      return {
        cursorType,
        cursorOrdinal: stored?.cursorOrdinal ?? 0,
        lastSyncedAtUtcMs: stored?.lastSyncedAtUtcMs,
        liveAckOrdinal: mailbox.ackOrdinal,
        liveLatestOrdinal: mailbox.latestOrdinal,
      };
    };
    const { channel } = remote;
    return {
      remoteName: remote.meta.name,
      remoteId: remote.meta.id,
      inboxCursor: cursorInfo("inbox", channel.inbox),
      outboxCursor: cursorInfo("outbox", channel.outbox),
      mailboxDepths: {
        inbox: channel.inbox.items.length,
        outbox: channel.outbox.items.length,
        deadLetter: channel.deadLetter.items.length,
      },
      connection: deriveConnectionHealth(channel.getConnectionState()),
    };
  }

  waitForSync(jobId: string, signal?: AbortSignal): Promise<SyncResult> {
    return this.syncAwaiter.waitForSync(jobId, signal);
  }

  /** Sizes for telemetry. */
  stats(): Record<string, number> {
    return {
      planKeyToJobUuid: this.planKeyToJobUuid.size,
      lastEnqueuedJobIdByKey: this.lastEnqueuedJobIdByKey.size,
      owed: this.owed.size,
      derivedThrough: this.derivedThrough.size,
      ...this.syncAwaiter.stats(),
    };
  }

  getSyncStatus(documentId: string): SyncStatus | undefined {
    return this.syncStatusTracker.getStatus(documentId);
  }

  onSyncStatusChange(callback: SyncStatusChangeCallback): () => void {
    return this.syncStatusTracker.onChange(callback);
  }

  /** Settles once the remotes' received markers are stored; rejects if one failed. */
  async receiptsStored(remoteNames?: Iterable<string>): Promise<void> {
    await Promise.all(this.markerWritesOf(remoteNames));
  }

  async resetSettled(name: string): Promise<void> {
    for (;;) {
      const pending = this.queuedResets.get(name) ?? this.resets.get(name);
      if (!pending) return;
      await pending.catch(() => undefined);
    }
  }

  /** Never joins a running rebuild: it may have read state older than the request. */
  resetChannel(remoteName: string): Promise<void> {
    const queued = this.queuedResets.get(remoteName);
    if (queued) return queued;
    const running = this.resets.get(remoteName);
    if (!running) return this.startReset(remoteName);
    const next = running
      .catch(() => undefined)
      .then(() => {
        this.queuedResets.delete(remoteName);
        return this.startReset(remoteName);
      });
    this.queuedResets.set(remoteName, next);
    return next;
  }

  private startReset(name: string): Promise<void> {
    const reset = this.rebuildChannel(name).finally(() => {
      this.resets.delete(name);
    });
    this.resets.set(name, reset);
    return reset;
  }

  /** On failure the remote is unregistered, record kept, and can be reset again. */
  private async rebuildChannel(name: string): Promise<void> {
    if (this.isShutdown) {
      throw new Error("SyncManager is shutdown and cannot reset remotes");
    }
    if (this.removing.has(name)) {
      throw new Error(`Remote with name '${name}' is being removed`);
    }
    const live = this.remotes.get(name);
    const meta = live?.meta ?? this.records.get(name);
    if (!meta) {
      throw new Error(`Remote with name '${name}' does not exist`);
    }

    this.removing.add(name);
    // Parked requeues reload as dead letters rather than carry over.
    const requeued = new Set(
      [...this.requeuedDeadLetterIds]
        .filter(([, pending]) => pending.remoteName === name)
        .map(([id]) => id),
    );
    if (live) {
      try {
        await this.teardownRemoteResources(live);
      } catch (error) {
        this.abandonReset(name, error);
        throw error;
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- isShutdown may change during await
    if (this.isShutdown) {
      const error = new Error("SyncManager shut down during the reset");
      this.abandonReset(name, error);
      throw error;
    }

    let channel: IChannel;
    try {
      channel = this.channelFactory.instance(
        meta.id,
        meta.name,
        meta.channelConfig,
        this.cursorStorage,
        meta.collectionId,
        meta.filter,
        this.operationIndex,
        meta.options,
      );
    } catch (error) {
      this.abandonReset(name, error);
      throw error;
    }
    const fresh: Remote = { meta, channel };
    this.remotes.set(name, fresh);
    if (live) this.carryParked(live, fresh, requeued);

    let unheard: SyncOperation[];
    try {
      unheard = await this.wireRemote(fresh, true);
    } catch (error) {
      this.removing.delete(name);
      await this.failReset(fresh, error);
      throw error;
    }
    this.removing.delete(name);

    try {
      await channel.init();
    } catch (error) {
      await this.failReset(fresh, error);
      throw error;
    }

    await this.activateRemote(fresh, unheard, channel.outbox.ackOrdinal);
  }

  /** A pushing remote never resends them, so the fresh inbox parks them again. */
  private carryParked(
    live: Remote,
    fresh: Remote,
    requeued: ReadonlySet<string>,
  ): void {
    for (const item of live.channel.inbox.items) {
      if (!this.parkedByQuarantine.has(item) || requeued.has(item.id)) continue;
      const copy = new SyncOperation(
        item.id,
        item.jobId,
        item.jobDependencies,
        item.remoteName,
        item.documentId,
        item.scopes,
        item.branch,
        item.operations,
      );
      fresh.channel.inbox.add(copy);
    }
  }

  /** Before a fresh channel is registered: nothing to tear down. */
  private abandonReset(name: string, error: unknown): void {
    this.logResetFailure(name, error);
    this.remotes.delete(name);
    this.removing.delete(name);
  }

  private async failReset(fresh: Remote, error: unknown): Promise<void> {
    this.logResetFailure(fresh.meta.name, error);
    await this.dropRemoteAfterFailedInit(fresh, false);
  }

  private logResetFailure(name: string, error: unknown): void {
    this.logger.error(
      "Resetting remote @name failed; it stays down until reset again or restarted: @error",
      name,
      error instanceof Error ? error.message : String(error),
    );
  }

  /**
   * Restores and wires the mailboxes; returns the inbox items not yet heard.
   * `strict` fails on a storage read rather than wiring a partial channel.
   */
  private async wireRemote(
    remote: Remote,
    strict = false,
  ): Promise<SyncOperation[]> {
    await this.loadDeadLetters(remote, strict);
    await this.restoreReceivedMarkers(remote, strict);
    // Restored, or pushed while the remote was reachable but unwired.
    const unheard = [...remote.channel.inbox.items];
    this.wireChannelCallbacks(remote);
    return unheard;
  }

  /** After init: hands over unheard items and starts the outbox backfill. */
  private async activateRemote(
    remote: Remote,
    unheard: SyncOperation[],
    backfillFrom: number,
  ): Promise<void> {
    const name = remote.meta.name;
    if (unheard.length > 0) this.handleInboxAdded(remote, unheard);
    await this.peerUpdates.get(name);

    this.owe(name, await this.watermarkHead());

    // backfill asynchronously -- don't block channel registration
    const backfillController = new AbortController();
    this.backfillAbortControllers.set(name, backfillController);
    void this.updateOutbox(
      remote,
      backfillFrom,
      OutboxMode.Backfill,
      backfillController.signal,
    )
      .catch((error) => {
        if (backfillController.signal.aborted) return;
        this.logger.error(
          "Backfill failed for remote @RemoteName: @Error",
          name,
          error instanceof Error ? error : new Error(String(error)),
        );
      })
      .finally(() => {
        this.backfillAbortControllers.delete(name);
        void this.drainPrunes();
      });
  }

  /** Keeps the row until the retry succeeds, so a crash cannot lose the op. */
  async requeueDeadLetter(remoteName: string, id: string): Promise<void> {
    const remote = this.getByName(remoteName);
    if (
      this.requeuesInFlight.has(id) ||
      this.requeuedDeadLetterIds.has(id) ||
      remote.channel.inbox.get(id)
    ) {
      return;
    }
    this.requeuesInFlight.add(id);
    try {
      await this.requeue(remote, remoteName, id);
    } finally {
      this.requeuesInFlight.delete(id);
    }
  }

  private async requeue(
    remote: Remote,
    remoteName: string,
    id: string,
  ): Promise<void> {
    const source = await this.findDeadLetter(remote, id);
    if (!source) {
      return;
    }
    this.assertServing(remote, id);
    const errorSource =
      source instanceof SyncOperation
        ? source.error?.source
        : source.errorSource;
    if (errorSource !== ChannelErrorSource.Inbox) {
      throw new SyncRepairRefusedError(
        `Cannot requeue dead letter '${id}' of '${remoteName}': it failed on the ${errorSource ?? "unknown"} side, not while applying here.`,
      );
    }

    const item = remote.channel.deadLetter.get(id);
    if (item) {
      remote.channel.deadLetter.remove(item);
    }
    this.requeuedDeadLetterIds.set(source.id, {
      remoteName: remote.meta.name,
      documentId: source.documentId,
    });
    const lift = await this.mayLiftQuarantine(source.documentId);
    try {
      this.assertServing(remote, id);
    } catch (error) {
      this.requeuedDeadLetterIds.delete(source.id);
      throw error;
    }

    const requeued = new SyncOperation(
      source.id,
      source.jobId,
      source.jobDependencies,
      source.remoteName,
      source.documentId,
      source.scopes,
      source.branch,
      source.operations,
    );
    // Parked while still quarantined, so the lift loads it ahead of later ops.
    remote.channel.inbox.add(requeued);
    if (lift) this.liftQuarantine(source.documentId);
  }

  /** A requeue into a channel torn down meanwhile would never load. */
  private assertServing(remote: Remote, id: string): void {
    const name = remote.meta.name;
    if (this.remotes.get(name) === remote && !this.removing.has(name)) return;
    throw new SyncRepairRefusedError(
      `Remote '${name}' was reset or removed while requeueing dead letter '${id}'; requeue it again`,
    );
  }

  private async liftQuarantineIfClear(documentId: string): Promise<void> {
    if (await this.mayLiftQuarantine(documentId)) {
      this.liftQuarantine(documentId);
    }
  }

  /** Whether the restart rule would lift it: no quarantining dead letter left. */
  private async mayLiftQuarantine(documentId: string): Promise<boolean> {
    if (!this.quarantinedDocumentIds.has(documentId)) return false;
    if (this.holdsQuarantiningDeadLetter(documentId)) return false;
    let stored: boolean;
    try {
      stored = await this.storesQuarantiningDeadLetter(documentId);
    } catch (error) {
      this.logger.warn(
        "Could not read dead letters for @documentId; its quarantine stays: @error",
        documentId,
        error instanceof Error ? error.message : String(error),
      );
      return false;
    }
    // A dead letter can land during the read, before its row does.
    return (
      !stored &&
      this.quarantinedDocumentIds.has(documentId) &&
      !this.holdsQuarantiningDeadLetter(documentId)
    );
  }

  private holdsQuarantiningDeadLetter(documentId: string): boolean {
    for (const remote of this.remotes.values()) {
      for (const item of remote.channel.deadLetter.items) {
        if (
          item.documentId === documentId &&
          !this.requeuedDeadLetterIds.has(item.id) &&
          quarantinesDocument(syncOperationErrorType(item.error))
        ) {
          return true;
        }
      }
    }
    return false;
  }

  /** The restart rule, less the rows kept only for a pending requeue. */
  private async storesQuarantiningDeadLetter(
    documentId: string,
  ): Promise<boolean> {
    const quarantined = await this.deadLetterStorage.listQuarantinedDocumentIds(
      undefined,
      [...this.requeuedDeadLetterIds.keys()],
    );
    return quarantined.includes(documentId);
  }

  /** Hands the document's parked inbox items to the apply path again. */
  private liftQuarantine(documentId: string): void {
    if (!this.quarantinedDocumentIds.delete(documentId)) return;
    for (const remote of this.remotes.values()) {
      // Its parked items come back through the fresh channel.
      if (this.removing.has(remote.meta.name)) continue;
      const parked = remote.channel.inbox.items
        .filter(
          (item) =>
            item.documentId === documentId && this.parkedByQuarantine.has(item),
        )
        .sort((a, b) => firstOrdinalOf(a) - firstOrdinalOf(b));
      if (parked.length === 0) continue;
      for (const item of parked) this.parkedByQuarantine.delete(item);
      // One batch rejects a repeated plan key.
      const rounds: SyncOperation[][] = [];
      const seen = new Map<string, number>();
      for (const item of parked) {
        const round = item.jobId ? (seen.get(item.jobId) ?? 0) : 0;
        if (item.jobId) seen.set(item.jobId, round + 1);
        (rounds[round] ??= []).push(item);
      }
      for (const round of rounds) this.handleInboxAdded(remote, round);
    }
  }

  /** A failed remove leaves a row for a later clear; the op itself is durable. */
  private async dropRequeuedDeadLetter(
    id: string,
    remoteName: string,
  ): Promise<void> {
    if (this.requeuedDeadLetterIds.get(id)?.remoteName !== remoteName) {
      return;
    }
    this.requeuedDeadLetterIds.delete(id);
    // A reset since the requeue reloaded the row into the fresh mailbox.
    const current = this.remotes.get(remoteName);
    const reloaded = current?.channel.deadLetter.get(id);
    if (current && reloaded) current.channel.deadLetter.remove(reloaded);
    try {
      await this.deadLetterStorage.remove(id);
    } catch (error) {
      this.logger.error(
        "Failed to remove a requeued dead letter after its retry succeeded (@id, @error)",
        id,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  async clearDeadLetter(remoteName: string, id: string): Promise<void> {
    const remote = this.getByName(remoteName);
    const source = await this.findDeadLetter(remote, id);
    // Storage removes by id alone, so another remote's row must not get here.
    if (!source) return;
    await this.deadLetterStorage.remove(id);
    // A reset during the remove can have reloaded the row into a fresh mailbox.
    for (const holder of new Set([remote, this.remotes.get(remoteName)])) {
      if (!holder) continue;
      const item = holder.channel.deadLetter.get(id);
      if (item) holder.channel.deadLetter.remove(item);
      // A requeue parked by the quarantine would otherwise load at the lift.
      const parked = holder.channel.inbox.get(id);
      if (parked && this.parkedByQuarantine.has(parked)) {
        this.parkedByQuarantine.delete(parked);
        parked.executed();
        holder.channel.inbox.remove(parked);
      }
    }
    this.requeuedDeadLetterIds.delete(id);
    await this.liftQuarantineIfClear(source.documentId);
  }

  /** Live item first; else scans storage for one the capped mailbox evicted. */
  private async findDeadLetter(
    remote: Remote,
    id: string,
  ): Promise<SyncOperation | DeadLetterRecord | undefined> {
    const item = remote.channel.deadLetter.get(id);
    if (item) {
      return item;
    }
    let cursor = "0";
    for (;;) {
      const page = await this.deadLetterStorage.list(remote.meta.name, {
        cursor,
        limit: this.config.maxDeadLettersPerRemote,
      });
      const match = page.results.find((record) => record.id === id);
      if (match) {
        return match;
      }
      if (!page.nextCursor) {
        return undefined;
      }
      cursor = page.nextCursor;
    }
  }

  private recordPlanKeyMapping(planKey: string, jobId: string): void {
    if (
      !this.planKeyToJobUuid.has(planKey) &&
      this.planKeyToJobUuid.size >= PLAN_KEY_TO_JOB_UUID_CAP
    ) {
      const oldest = this.planKeyToJobUuid.keys().next().value;
      if (oldest !== undefined) {
        this.planKeyToJobUuid.delete(oldest);
      }
    }
    this.planKeyToJobUuid.set(planKey, jobId);
  }

  private wireChannelCallbacks(remote: Remote): void {
    remote.channel.inbox.onAdded((syncOps) =>
      this.handleInboxAdded(remote, syncOps),
    );
    remote.channel.inbox.onRemoved((syncOps) =>
      this.handleInboxRemoved(remote, syncOps),
    );

    remote.channel.onHolderPoll?.((polledAtUtcMs) =>
      this.handleHolderPoll(remote, polledAtUtcMs),
    );

    remote.channel.setLocalManifest?.(() => this.manifest);
    const unsubscribePeer = remote.channel.onPeerManifest?.(
      (manifest, undelivered) =>
        this.queuePeerManifest(remote, manifest, undelivered).catch(() => {}),
    );
    if (unsubscribePeer) {
      this.peerUnsubscribes.set(remote.meta.name, unsubscribePeer);
    }

    this.syncStatusTracker.trackRemote(remote.meta.name, remote.channel);

    const unsubscribe = remote.channel.onConnectionStateChange((snapshot) => {
      void this.eventBus
        .emit(SyncEventTypes.CONNECTION_STATE_CHANGED, {
          remoteName: remote.meta.name,
          remoteId: remote.meta.id,
          previous: snapshot.state,
          current: snapshot.state,
          snapshot,
        } satisfies ConnectionStateChangedEvent)
        .catch(() => {});
    });
    this.connectionStateUnsubscribes.set(remote.meta.name, unsubscribe);

    remote.channel.deadLetter.onAdded((added) => {
      // A peer that refused a document it announced: a hold, not a failure.
      const refusals = added.filter(
        (syncOp) =>
          syncOp.error?.source === ChannelErrorSource.Outbox &&
          syncOperationErrorType(syncOp.error) === "UNSUPPORTED_PROTOCOL",
      );
      if (refusals.length > 0) {
        remote.channel.deadLetter.remove(...refusals);
        for (const syncOp of refusals) {
          void this.holdRefused(remote, syncOp).catch(() => {});
        }
      }
      const remaining = added.filter((syncOp) => !refusals.includes(syncOp));
      // Quarantine would withhold the marker; persisting would keep a payload.
      const purged = remaining.filter((syncOp) =>
        this.purgedDocumentIds.has(syncOp.documentId),
      );
      for (const syncOp of purged) {
        this.logger.warn(
          "Dead letter for purged document (@remote, @documentId, @error)",
          remote.meta.name,
          syncOp.documentId,
          syncOp.error?.message ?? "unknown",
        );
        if (syncOp.error?.source !== ChannelErrorSource.Outbox) continue;
        if (syncOperationErrorType(syncOp.error) !== "MARKER_REFUSED") continue;
        const refusal = {
          remoteName: remote.meta.name,
          documentId: syncOp.documentId,
          branch: syncOp.branch,
          errorMessage: syncOp.error.error.message,
        };
        void this.recordPurgeRefusal(refusal).catch((error: unknown) => {
          this.logger.error(
            "Recording a refused marker failed (@remote, @documentId, @error)",
            refusal.remoteName,
            refusal.documentId,
            error instanceof Error ? error.message : String(error),
          );
          // The remote repeats its report each poll; hear the next one.
          remote.channel.forgetMarkerRefusal?.(
            refusal.documentId,
            refusal.branch,
          );
        });
      }
      if (purged.length > 0) remote.channel.deadLetter.remove(...purged);
      const syncOps = remaining.filter((syncOp) => !purged.includes(syncOp));

      for (const syncOp of syncOps) {
        this.requeuedDeadLetterIds.delete(syncOp.id);
        this.logger.error(
          "Dead letter (@remote, @documentId, @jobId, @error, @dependencies)",
          remote.meta.name,
          syncOp.documentId,
          syncOp.jobId,
          syncOp.error?.message ?? "unknown",
          syncOp.jobDependencies,
        );

        const errorType = syncOperationErrorType(syncOp.error);

        // A held auth operation must keep syncing: reconciling the two policies
        // needs the traffic a quarantine would stop, in both directions.
        if (quarantinesDocument(errorType)) {
          this.quarantinedDocumentIds.add(syncOp.documentId);
        }

        const record: DeadLetterRecord = {
          id: syncOp.id,
          jobId: syncOp.jobId,
          jobDependencies: syncOp.jobDependencies,
          remoteName: syncOp.remoteName,
          documentId: syncOp.documentId,
          scopes: syncOp.scopes,
          branch: syncOp.branch,
          // A refused marker's job dropped the rest; they are not the record.
          operations: carriesMarker(syncOp)
            ? syncOp.operations.filter((op) => isPurgeMarker(op))
            : syncOp.operations,
          errorSource: syncOp.error?.source ?? ChannelErrorSource.None,
          errorMessage: syncOp.error?.error.message ?? "unknown",
          errorType,
        };

        void this.deadLetterStorage.add(record).catch((err) => {
          if (DocumentPurgedError.isError(err)) {
            this.tombstone(record.documentId);
            return;
          }
          this.logger.error(
            "Failed to persist dead letter (@id, @error)",
            record.id,
            err instanceof Error ? err.message : String(err),
          );
        });

        void this.eventBus
          .emit(SyncEventTypes.DEAD_LETTER_ADDED, {
            id: record.id,
            jobId: record.jobId,
            remoteName: record.remoteName,
            documentId: record.documentId,
            errorSource: record.errorSource,
            errorType: record.errorType,
          } satisfies DeadLetterAddedEvent)
          .catch(() => {});
      }

      // Evict oldest dead letters from mailbox if over capacity
      const items = remote.channel.deadLetter.items;
      if (items.length > this.config.maxDeadLettersPerRemote) {
        const excessCount = items.length - this.config.maxDeadLettersPerRemote;
        const toEvict = items.slice(0, excessCount);
        remote.channel.deadLetter.remove(...toEvict);
      }
    });
  }

  /**
   * A stored refusal of a document this reactor now runs answers an earlier
   * revision of it. The sender releases its hold on the new revision, and
   * reporting the refusal again would re-hold the document.
   */
  private async isStaleRefusal(record: DeadLetterRecord): Promise<boolean> {
    if (
      record.errorSource !== ChannelErrorSource.Inbox ||
      record.errorType !== "UNSUPPORTED_PROTOCOL"
    ) {
      return false;
    }
    const versions =
      createdVersions(record.operations, record.documentId) ??
      (await this.versionsOf(record.documentId, record.branch));
    return (
      versions !== undefined &&
      holdReason(this.localSupport, versions, this.capabilities) === undefined
    );
  }

  /** Stale refusals are dropped before the limit, so they take no slot. */
  private async loadDeadLetters(remote: Remote, strict = false): Promise<void> {
    const limit = this.config.maxDeadLettersPerRemote;
    const records: DeadLetterRecord[] = [];
    const stale: DeadLetterRecord[] = [];
    try {
      let cursor: string | undefined = "0";
      while (cursor !== undefined && records.length < limit) {
        const page = await this.deadLetterStorage.list(remote.meta.name, {
          cursor,
          limit,
        });
        for (const record of page.results) {
          if (await this.isStaleRefusal(record)) stale.push(record);
          else if (records.length < limit) records.push(record);
        }
        cursor = page.nextCursor;
      }
    } catch (error) {
      if (strict) throw error;
      this.logger.error(
        "Failed to load dead letters for remote (@name, @error)",
        remote.meta.name,
        error instanceof Error ? error.message : String(error),
      );
      return;
    }

    await Promise.all(
      stale.map((record) =>
        this.deadLetterStorage.remove(record.id).catch((error: unknown) => {
          this.logger.error(
            "Failed to drop a stale refusal (@id, @error)",
            record.id,
            error instanceof Error ? error.message : String(error),
          );
        }),
      ),
    );

    if (records.length === 0) {
      return;
    }

    // Records come in ordinal DESC order (newest first).
    // Reverse so the Map maintains chronological insertion order (oldest first),
    // which makes eviction (slice from the front) straightforward.
    records.reverse();

    const syncOps: SyncOperation[] = [];
    for (const record of records) {
      const syncOp = new SyncOperation(
        record.id,
        record.jobId,
        record.jobDependencies,
        record.remoteName,
        record.documentId,
        record.scopes,
        record.branch,
        record.operations,
      );
      // The stored classification is carried rather than re-derived: only the
      // message was persisted, so a rebuilt Error has no name to classify by,
      // and a non-quarantining type would come back as quarantining.
      syncOp.failed(
        new ChannelError(
          record.errorSource,
          new Error(record.errorMessage),
          record.errorType,
        ),
      );
      syncOps.push(syncOp);
    }

    remote.channel.deadLetter.add(...syncOps);

    this.logger.debug(
      "Loaded @count persisted dead letters for remote @name",
      records.length,
      remote.meta.name,
    );
  }

  private getRemotesForCollection(collectionId: string): Remote[] {
    return Array.from(this.remotes.values()).filter(
      (remote) =>
        remote.meta.collectionId.key === collectionId &&
        !this.removing.has(remote.meta.name),
    );
  }

  private async processCompleteBatch(batch: PreparedBatch): Promise<void> {
    if (this.isShutdown) return;

    for (const { event } of batch.entries) {
      for (const op of event.operations) {
        if (isPurgeMarker(op)) this.tombstone(op.context.documentId);
      }
    }

    // get the unique set of collection ids
    const collectionIds = [
      ...new Set(
        Object.values(batch.collectionMemberships).flatMap(
          (collections) => collections,
        ),
      ),
    ];

    // get the unique set of affected remotes
    const affectedRemotes: Remote[] = [];
    for (const collectionId of collectionIds) {
      const remotes = this.getRemotesForCollection(collectionId);
      for (const remote of remotes) {
        if (!affectedRemotes.includes(remote)) {
          affectedRemotes.push(remote);
        }
      }
    }

    // ack matching inbox items
    for (const remote of affectedRemotes) {
      trimMailboxFromBatch(remote.channel.inbox, batch);
    }

    // With no other write open, this batch's own operations are settled now.
    const through = await this.watermark.refresh();
    let batchMax = 0;
    for (const { event } of batch.entries) {
      for (const op of event.operations) {
        batchMax = Math.max(batchMax, op.context.ordinal);
      }
    }

    // finally, work through the affected remotes and backfill based on the last operation in the outbox
    for (const remote of affectedRemotes) {
      // A drain between two derivations can remove a remote this list was
      // built before, so membership is read again rather than assumed.
      if (
        !this.remotes.has(remote.meta.name) ||
        this.removing.has(remote.meta.name)
      ) {
        continue;
      }

      if (this.defersOutbox(remote)) continue;
      await this.updateOutbox(
        remote,
        remote.channel.outbox.latestOrdinal,
        OutboxMode.BatchTriggered,
      );
      if (batchMax > through) {
        this.owe(remote.meta.name, batchMax);
      }
    }

    await this.drainPrunes();
  }

  /** Derives every owed remote up to the watermark. */
  private async deriveSettled(): Promise<void> {
    if (this.isShutdown) return;
    const through = this.watermark.settledThrough;
    await this.oweSettledRange(through);
    for (const [name, upTo] of [...this.owed]) {
      const remote = this.remotes.get(name);
      if (!remote || this.removing.has(name)) {
        this.owed.delete(name);
        continue;
      }
      if (this.defersOutbox(remote)) {
        // Waking derives through a later watermark, and owes the rest then.
        this.owed.delete(name);
        continue;
      }
      await this.updateOutbox(
        remote,
        remote.channel.outbox.latestOrdinal,
        OutboxMode.BatchTriggered,
      );
      if (through >= upTo) this.owed.delete(name);
    }
    await this.drainPrunes();
  }

  /** Owes the remotes of every collection that moved, event or not. */
  private async oweSettledRange(through: number): Promise<void> {
    if (through <= this.sweptThrough) return;
    const among = [
      ...new Set(
        [...this.remotes.values()]
          .filter(
            (remote) =>
              !this.removing.has(remote.meta.name) &&
              !this.defersOutbox(remote) &&
              (this.derivedThrough.get(remote.meta.name) ?? -1) < through,
          )
          .map((remote) => remote.meta.collectionId.key),
      ),
    ];
    // A remote added later is owed the head on add(); one derived through
    // `through` has read the range already.
    if (among.length === 0) {
      this.sweptThrough = through;
      return;
    }
    let collectionIds: string[];
    try {
      collectionIds = await this.operationIndex.getCollectionsInRange(
        this.sweptThrough,
        through,
        among,
        this.abortController.signal,
      );
    } catch (error) {
      this.logger.warn(
        "Settled range sweep failed; the next advance retries it: @error",
        error,
      );
      return;
    }
    for (const collectionId of collectionIds) {
      for (const remote of this.getRemotesForCollection(collectionId)) {
        const name = remote.meta.name;
        if ((this.derivedThrough.get(name) ?? -1) < through) {
          this.owe(name, through);
        }
      }
    }
    this.sweptThrough = through;
  }

  /** Whether a served remote's holder has been silent past the idle window. */
  private isIdle(remote: Remote): boolean {
    const windowMs = this.config.idleRemoteWindowMs;
    if (windowMs <= 0 || !remote.channel.onHolderPoll) return false;
    const last = remote.channel.lastHolderPollUtcMs();
    if (last === undefined || last <= 0) return false;
    return Date.now() - last >= windowMs;
  }

  /**
   * Whether this remote's outbox is left as it is for now: nobody polls it, or
   * its holder just came back and {@link wake} derives what it missed.
   *
   * An idle remote is marked, because the poll that ends its silence also makes
   * it look live: the mark is what says its outbox stops at `latestOrdinal`.
   */
  private defersOutbox(remote: Remote): boolean {
    const name = remote.meta.name;
    if (this.idle.has(name) || this.waking.has(name)) return true;
    if (!this.isIdle(remote)) return false;
    this.idle.add(name);
    return true;
  }

  private handleHolderPoll(remote: Remote, polledAtUtcMs: number): void {
    const name = remote.meta.name;
    if (
      this.isShutdown ||
      this.remotes.get(name) !== remote ||
      this.removing.has(name)
    ) {
      return;
    }
    this.restoredPolls.delete(name);
    this.storeHolderPoll(name, polledAtUtcMs);
    if (this.idle.has(name)) void this.wake(remote);
  }

  /** At most once per interval: polls come every two seconds from every holder. */
  private storeHolderPoll(name: string, polledAtUtcMs: number): void {
    const stored = this.holderPollStoredAt.get(name);
    if (
      stored !== undefined &&
      polledAtUtcMs - stored < HOLDER_POLL_WRITE_INTERVAL_MS
    ) {
      return;
    }
    this.holderPollStoredAt.set(name, polledAtUtcMs);
    this.remoteStorage
      .recordPoll?.(name, polledAtUtcMs)
      .catch((error: unknown) => {
        this.logger.warn(
          "Failed to store the last poll of remote @name; the next interval tries again: @error",
          name,
          error instanceof Error ? error.message : String(error),
        );
      });
  }

  /**
   * Derives what an idle remote missed, now that its holder polls again.
   *
   * It starts at `latestOrdinal`, where the outbox was left: the stored cursor
   * after a restart, the last derived ordinal otherwise. Other derivations of
   * this remote wait until it ends, since one beside it would read the same
   * range and queue it twice; the settled pass after it covers what they left.
   */
  private async wake(remote: Remote): Promise<void> {
    const name = remote.meta.name;
    this.idle.delete(name);
    this.waking.add(name);
    const controller = new AbortController();
    this.backfillAbortControllers.set(name, controller);
    try {
      await this.updateOutbox(
        remote,
        remote.channel.outbox.latestOrdinal,
        OutboxMode.Backfill,
        controller.signal,
      );
    } catch (error) {
      if (!controller.signal.aborted && !this.isShutdown) {
        this.logger.error(
          "Deriving the outbox of returned remote @RemoteName failed; the next settled pass retries it: @Error",
          name,
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    } finally {
      if (this.backfillAbortControllers.get(name) === controller) {
        this.backfillAbortControllers.delete(name);
      }
      this.waking.delete(name);
    }
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- changes during the await
    if (this.isShutdown || this.remotes.get(name) !== remote) return;
    this.owe(name, await this.watermarkHead());
    await this.batchAggregator.enqueueSettled();
    await this.drainPrunes();
  }

  private owe(name: string, upTo: number): void {
    this.owed.set(name, Math.max(this.owed.get(name) ?? 0, upTo));
  }

  /** The sequence head after a fresh probe; a remote is owed through it. */
  private async watermarkHead(): Promise<number> {
    try {
      await this.watermark.refresh();
    } catch (error) {
      this.logger.warn(
        "Settled watermark probe failed; owed remotes wait for the next one: @error",
        error,
      );
    }
    return this.watermark.status().head;
  }

  private handleInboxAdded(remote: Remote, syncOps: SyncOperation[]): void {
    if (this.isShutdown) {
      return;
    }

    const eligible: SyncOperation[] = [];
    const dropped: SyncOperation[] = [];
    const received = this.receivedMarkersOf(remote.meta.name);
    const applied = this.appliedMarkers.get(remote.meta.name);
    // A resent marker whose first copy is still loading or awaiting a retry.
    const loading = (id: string, syncOp: SyncOperation): boolean => {
      const item = received.get(id);
      return (
        item !== undefined &&
        item !== syncOp &&
        item.status !== SyncOperationStatus.Applied &&
        remote.channel.inbox.get(item.id) === item
      );
    };
    for (const syncOp of syncOps) {
      if (carriesMarker(syncOp)) {
        const ids = markerIdsOf(syncOp);
        if (applied !== undefined && ids.every((id) => applied.has(id))) {
          // Re-pushed while the ack is held below a marker already applied.
          dropped.push(syncOp);
        } else if (ids.every((id) => loading(id, syncOp))) {
          // Stored again: the pusher resends when its earlier ack failed.
          this.storeReceivedMarker(remote, syncOp);
          dropped.push(syncOp);
        } else {
          for (const id of ids) received.set(id, syncOp);
          this.storeReceivedMarker(remote, syncOp);
          eligible.push(syncOp);
        }
      } else if (this.purgedDocumentIds.has(syncOp.documentId)) {
        dropped.push(syncOp);
        void this.dropRequeuedDeadLetter(syncOp.id, remote.meta.name);
      } else if (!this.quarantinedDocumentIds.has(syncOp.documentId)) {
        eligible.push(syncOp);
      } else if (
        // A requeue parks as its own copy; its row goes only once it loads.
        !this.requeuedDeadLetterIds.has(syncOp.id) &&
        this.parkedCopyOf(remote, syncOp)
      ) {
        // Its ordinals are held by the parked copy; two would share a plan key.
        dropped.push(syncOp);
      } else {
        // Left in the inbox unapplied, which holds the cursor below it. Memory
        // only: a push-fed channel loses it on restart unless the client
        // re-pushes, as on main.
        this.parkedByQuarantine.add(syncOp);
      }
    }
    // A purged id's history is gone here; a job or a dead letter would restore it.
    for (const syncOp of dropped) {
      this.logger.debug(
        "Dropping received operations of a purged, already-loading or already-parked document (@remote, @documentId)",
        remote.meta.name,
        syncOp.documentId,
      );
      syncOp.executed();
    }
    if (dropped.length > 0) remote.channel.inbox.remove(...dropped);
    if (eligible.length === 0) return;

    const keyed: SyncOperation[] = [];
    const nonKeyed: SyncOperation[] = [];

    for (const syncOp of eligible) {
      if (syncOp.jobId) {
        keyed.push(syncOp);
      } else {
        nonKeyed.push(syncOp);
      }
    }

    for (const syncOp of nonKeyed) {
      void this.applyInboxJob(remote, syncOp);
    }

    if (keyed.length > 0) {
      const allItems = keyed.map((syncOp) => ({ remote, syncOp }));
      const chunks = chunkSyncOperations(
        allItems,
        this.config.maxInboxBatchSize,
      );
      void this.processInboxChunks(chunks);
    }
  }

  private parkedCopyOf(remote: Remote, syncOp: SyncOperation): boolean {
    const ops = syncOp.operations.map((op) => op.operation);
    if (ops.length === 0) return false;
    return remote.channel.inbox.items.some(
      (item) =>
        item !== syncOp &&
        this.parkedByQuarantine.has(item) &&
        item.documentId === syncOp.documentId &&
        item.branch === syncOp.branch &&
        item.jobId === syncOp.jobId &&
        ops.every((op) =>
          item.operations.some(
            ({ operation }) =>
              operation.id === op.id && operation.index === op.index,
          ),
        ),
    );
  }

  /** Forgets a marker once the item loading it leaves the inbox. */
  private handleInboxRemoved(remote: Remote, syncOps: SyncOperation[]): void {
    const name = remote.meta.name;
    const received = this.receivedMarkers.get(name);
    if (received !== undefined && received.size > 0) {
      for (const syncOp of syncOps) {
        for (const id of markerIdsOf(syncOp)) {
          if (received.get(id) !== syncOp) continue;
          received.delete(id);
          this.writeMarker(name, id, () => this.markerStorage.remove(name, id));
          if (syncOp.status === SyncOperationStatus.Applied) {
            this.rememberAppliedMarker(name, id, syncOp);
          }
        }
      }
    }
    this.forgetAckedMarkers(remote);
  }

  /** Kept until the ack passes it: the pusher re-pushes everything above the ack. */
  private rememberAppliedMarker(
    name: string,
    id: string,
    syncOp: SyncOperation,
  ): void {
    let applied = this.appliedMarkers.get(name);
    if (applied === undefined) {
      applied = new Map();
      this.appliedMarkers.set(name, applied);
    }
    let ordinal = 0;
    for (const op of syncOp.operations) {
      ordinal = Math.max(ordinal, op.context.ordinal);
    }
    applied.set(id, ordinal);
  }

  private forgetAckedMarkers(remote: Remote): void {
    const name = remote.meta.name;
    const applied = this.appliedMarkers.get(name);
    if (applied === undefined) return;
    const ack = remote.channel.inbox.ackOrdinal;
    for (const [id, ordinal] of applied) {
      if (ordinal <= ack) applied.delete(id);
    }
    if (applied.size === 0) this.appliedMarkers.delete(name);
  }

  private markerWritesOf(remoteNames?: Iterable<string>): Promise<void>[] {
    if (remoteNames === undefined) return [...this.markerWrites.values()];
    const prefixes = [...remoteNames].map((name) => `${name}\u0000`);
    return [...this.markerWrites]
      .filter(([key]) => prefixes.some((prefix) => key.startsWith(prefix)))
      .map(([, write]) => write);
  }

  /** Kept until its outcome, so a restart does not ack past it unapplied. */
  private storeReceivedMarker(remote: Remote, syncOp: SyncOperation): void {
    if (this.restoredMarkers.has(syncOp)) return;
    if (this.purgedDocumentIds.has(syncOp.documentId)) return;
    const name = remote.meta.name;
    for (const operation of syncOp.operations) {
      if (!isPurgeMarker(operation)) continue;
      const markerId = operation.operation.id;
      this.writeMarker(name, markerId, () =>
        this.markerStorage.upsert({
          remoteName: name,
          markerId,
          documentId: syncOp.documentId,
          branch: syncOp.branch,
          operation,
          receivedAtUtcMs: Date.now(),
        }),
      );
    }
  }

  private writeMarker(
    remoteName: string,
    markerId: string,
    write: () => Promise<void>,
  ): void {
    const key = `${remoteName}\u0000${markerId}`;
    const next = (this.markerWrites.get(key) ?? Promise.resolve())
      .catch(() => undefined)
      .then(write);
    this.markerWrites.set(key, next);
    const settle = () => {
      if (this.markerWrites.get(key) === next) this.markerWrites.delete(key);
    };
    next.then(settle, (error: unknown) => {
      this.logger.error(
        "Failed to store received marker (@remote, @markerId, @error)",
        remoteName,
        markerId,
        error instanceof Error ? error.message : String(error),
      );
      settle();
    });
  }

  /** Queued before init resets latestOrdinal, so a puller is re-served above it. */
  private async restoreReceivedMarkers(
    remote: Remote,
    strict = false,
  ): Promise<void> {
    const name = remote.meta.name;
    let records;
    try {
      records = await this.markerStorage.list(name);
    } catch (error) {
      if (strict) throw error;
      this.logger.error(
        "Failed to load received markers for remote (@name, @error)",
        name,
        error instanceof Error ? error.message : String(error),
      );
      return;
    }
    if (records.length === 0) return;
    const syncOps = records.map((record) => {
      const syncOp = new SyncOperation(
        crypto.randomUUID(),
        "",
        [],
        name,
        record.documentId,
        [record.operation.context.scope],
        record.branch,
        [record.operation],
      );
      syncOp.transported();
      this.restoredMarkers.add(syncOp);
      return syncOp;
    });
    // Loaded only once init has run, via handleInboxAdded.
    remote.channel.inbox.add(...syncOps);
  }

  private receivedMarkersOf(name: string): Map<string, SyncOperation> {
    let received = this.receivedMarkers.get(name);
    if (received === undefined) {
      received = new Map();
      this.receivedMarkers.set(name, received);
    }
    return received;
  }

  private processInboxChunks(chunks: InboxItem[][]): Promise<void> {
    return Promise.all(chunks.map((chunk) => this.queueInboxChunk(chunk))).then(
      () => undefined,
    );
  }

  /**
   * Queues a chunk behind every chunk it shares a lane key with and beside the
   * rest, so one document's stalled or failing load does not hold up another's.
   */
  private queueInboxChunk(chunk: InboxItem[]): Promise<void> {
    const keys = this.inboxLaneKeys(chunk);
    const predecessors: Array<Promise<void>> = [];
    for (const key of keys) {
      const tail = this.inboxLanes.get(key);
      if (tail !== undefined) predecessors.push(tail);
    }

    const lane = Promise.all(predecessors)
      .then(() => this.runInboxChunk(chunk))
      .catch((err: unknown) => {
        this.logger.error(
          "Inbox chunk processing failed (@error)",
          err instanceof Error ? err.message : String(err),
        );
      });

    for (const key of keys) this.inboxLanes.set(key, lane);
    void lane.then(() => {
      for (const key of keys) {
        if (this.inboxLanes.get(key) === lane) this.inboxLanes.delete(key);
      }
    });
    return lane;
  }

  /**
   * The documents a chunk writes, since the FIFO dependency reads the job last
   * enqueued for its document, and the plan keys its edges name, since a
   * cross-chunk edge resolves only once its provider is enqueued. Per document
   * rather than per scope or branch: the queue serialises a document across both.
   */
  private inboxLaneKeys(chunk: InboxItem[]): string[] {
    const keys = new Set<string>();
    for (const { syncOp } of chunk) {
      keys.add(`doc ${syncOp.documentId}`);
      keys.add(`plan ${syncOp.jobId}`);
      for (const dep of syncOp.jobDependencies) {
        if (dep) keys.add(`plan ${dep}`);
      }
    }
    return [...keys];
  }

  /**
   * Settles once the chunk is enqueued, which is all its lane waits for; the
   * queue orders the writes. The slot is released there too, and the items
   * then resolve beside one another, unbounded: each is a passive wait on a
   * job for an item the inbox already holds.
   */
  private async runInboxChunk(chunk: InboxItem[]): Promise<void> {
    if (this.isShutdown) return;
    await this.acquireInboxSlot();
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- isShutdown may change during await
    if (this.isShutdown) {
      this.releaseInboxSlot();
      return;
    }

    let enqueued: InboxBatchEnqueued | undefined;
    try {
      enqueued = await this.enqueueInboxBatch(chunk);
    } finally {
      this.releaseInboxSlot();
    }
    if (enqueued === undefined) return;

    void this.resolveInboxBatch(enqueued).catch((err: unknown) => {
      this.logger.error(
        "Inbox chunk resolution failed (@error)",
        err instanceof Error ? err.message : String(err),
      );
    });
  }

  private acquireInboxSlot(): Promise<void> {
    if (this.inboxChunksInFlight < this.config.maxConcurrentInboxChunks) {
      this.inboxChunksInFlight++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.inboxSlotWaiters.push(resolve);
    });
  }

  /** Hands the slot straight to a waiter rather than freeing it. */
  private releaseInboxSlot(): void {
    const waiter = this.inboxSlotWaiters.shift();
    if (waiter !== undefined) {
      waiter();
      return;
    }
    this.inboxChunksInFlight--;
  }

  private async applyInboxJob(
    remote: Remote,
    syncOp: SyncOperation,
  ): Promise<void> {
    const refused = await this.refuseOnReceipt(remote, [syncOp]);
    if (refused.size > 0) {
      return;
    }

    const operations: Operation[] = syncOp.operations.map((op) => op.operation);

    let jobInfo;
    try {
      jobInfo = await this.reactor.load(
        syncOp.documentId,
        syncOp.branch,
        operations,
        this.abortController.signal,
        cursorProtectedLoadMeta(remote.meta.name),
      );
    } catch (error) {
      if (this.isShutdown) return;
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.error(
        "Failed to load operations from inbox (@remote, @documentId, @error)",
        remote.meta.name,
        syncOp.documentId,
        err.message,
      );
      if (carriesMarker(syncOp)) {
        this.retryMarker(remote, syncOp, err.message);
        return;
      }
      const channelError = new ChannelError(ChannelErrorSource.Inbox, err);
      syncOp.failed(channelError);
      remote.channel.deadLetter.add(syncOp);
      remote.channel.inbox.remove(syncOp);
      return;
    }
    if (syncOp.jobId) this.recordPlanKeyMapping(syncOp.jobId, jobInfo.id);

    let completedJobInfo;
    try {
      completedJobInfo = await this.awaiter.waitForJob(
        jobInfo.id,
        this.abortController.signal,
      );
    } catch (error) {
      if (this.isShutdown) return;
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.error(
        "Failed to wait for job completion (@remote, @documentId, @jobId, @error)",
        remote.meta.name,
        syncOp.documentId,
        jobInfo.id,
        err.message,
      );
      if (carriesMarker(syncOp)) {
        this.retryMarker(remote, syncOp, err.message);
        return;
      }
      const channelError = new ChannelError(ChannelErrorSource.Inbox, err);
      syncOp.failed(channelError);
      remote.channel.deadLetter.add(syncOp);
      remote.channel.inbox.remove(syncOp);
      return;
    }

    if (this.isShutdown) return;

    let resolved = false;
    if (completedJobInfo.status !== JobStatus.FAILED) {
      syncOp.executed();
      if (carriesMarker(syncOp)) this.tombstone(syncOp.documentId);
      resolved = true;
    } else if (isPurgedFailure(completedJobInfo.error, syncOp.documentId)) {
      this.tombstone(syncOp.documentId);
      syncOp.executed();
      resolved = true;
    } else {
      const errorMessage = completedJobInfo.error?.message || "Unknown error";
      this.logger.error(
        "Failed to apply operations from inbox (@remote, @documentId, @jobId, @error)",
        remote.meta.name,
        syncOp.documentId,
        completedJobInfo.id,
        errorMessage,
      );
      if (carriesMarker(syncOp) && !isRefusedMarker(completedJobInfo.error)) {
        this.retryMarker(remote, syncOp, errorMessage);
        return;
      }
      syncOp.failed(this.inboxFailure(syncOp, completedJobInfo.error));
      remote.channel.deadLetter.add(syncOp);
    }

    this.markerRetries.delete(syncOp.id);
    remote.channel.inbox.remove(syncOp);

    if (resolved) {
      await this.dropRequeuedDeadLetter(syncOp.id, remote.meta.name);
    }
  }

  /** Reloads a marker with backoff; it stays in the inbox, not dead-lettered. */
  private retryMarker(
    remote: Remote,
    syncOp: SyncOperation,
    reason: string,
  ): void {
    if (this.isShutdown) return;
    const attempt = (this.markerRetries.get(syncOp.id)?.attempt ?? 0) + 1;
    const delay = calculateBackoffDelay(
      attempt,
      this.config.markerRetryBaseDelayMs,
      this.config.markerRetryMaxDelayMs,
      Math.random(),
    );
    this.logger.warn(
      "Purge marker load failed; retrying (@remote, @documentId, @attempt, @delayMs, @error)",
      remote.meta.name,
      syncOp.documentId,
      attempt,
      Math.round(delay),
      reason,
    );
    const timer = setTimeout(() => {
      void this.redeliverMarker(remote, syncOp).catch((error: unknown) => {
        this.logger.error(
          "Purge marker retry failed (@remote, @documentId, @error)",
          remote.meta.name,
          syncOp.documentId,
          error instanceof Error ? error.message : String(error),
        );
      });
    }, delay);
    if (typeof timer === "object" && "unref" in timer) timer.unref();
    this.markerRetries.set(syncOp.id, {
      remoteName: remote.meta.name,
      attempt,
      timer,
    });
  }

  private async redeliverMarker(
    remote: Remote,
    syncOp: SyncOperation,
  ): Promise<void> {
    const name = remote.meta.name;
    if (
      this.isShutdown ||
      this.remotes.get(name) !== remote ||
      this.removing.has(name) ||
      remote.channel.inbox.get(syncOp.id) !== syncOp
    ) {
      this.markerRetries.delete(syncOp.id);
      return;
    }
    if (this.purgedDocumentIds.has(syncOp.documentId)) {
      this.markerRetries.delete(syncOp.id);
      syncOp.executed();
      remote.channel.inbox.remove(syncOp);
      await this.dropRequeuedDeadLetter(syncOp.id, name);
      return;
    }
    await this.applyInboxJob(remote, syncOp);
  }

  /** Enqueues one chunk's loads; the resolution runs outside the lane. */
  private async enqueueInboxBatch(
    received: InboxItem[],
  ): Promise<InboxBatchEnqueued | undefined> {
    const refused = new Set<SyncOperation>();
    for (const { remote, syncOp } of received) {
      const refusals = await this.refuseOnReceipt(remote, [syncOp]);
      for (const refusal of refusals) {
        refused.add(refusal);
      }
    }
    const items = received.filter(({ syncOp }) => !refused.has(syncOp));
    if (items.length === 0) return undefined;
    const sourceRemote = items[0].remote.meta.name;

    const chunkKeys = new Set(items.map(({ syncOp }) => syncOp.jobId));
    const jobs = items.map(({ syncOp }) => {
      const dependsOn: string[] = [];
      const externalDeps: string[] = [];
      for (const dep of syncOp.jobDependencies) {
        if (!dep) continue;
        if (chunkKeys.has(dep)) {
          dependsOn.push(dep);
        } else {
          const uuid = this.planKeyToJobUuid.get(dep);
          if (uuid !== undefined) externalDeps.push(uuid);
        }
      }
      const fifoKey = `${syncOp.documentId}:${syncOp.scopes[0]}:${syncOp.branch}`;
      const prevUuid = this.lastEnqueuedJobIdByKey.get(fifoKey);
      if (prevUuid !== undefined) externalDeps.push(prevUuid);
      return {
        key: syncOp.jobId,
        documentId: syncOp.documentId,
        scope: syncOp.scopes[0],
        branch: syncOp.branch,
        operations: syncOp.operations.map((op) => op.operation),
        dependsOn,
        externalDeps,
      };
    });

    const request: BatchLoadRequest = { jobs };

    let result: BatchLoadResult;
    try {
      result = await this.reactor.loadBatch(
        request,
        this.abortController.signal,
        cursorProtectedLoadMeta(sourceRemote),
      );
    } catch (error) {
      if (this.isShutdown) return undefined;
      for (const { remote, syncOp } of items) {
        const err = error instanceof Error ? error : new Error(String(error));
        if (carriesMarker(syncOp)) {
          this.retryMarker(remote, syncOp, err.message);
          continue;
        }
        syncOp.failed(new ChannelError(ChannelErrorSource.Inbox, err));
        remote.channel.deadLetter.add(syncOp);
        remote.channel.inbox.remove(syncOp);
      }
      return undefined;
    }

    if (this.isShutdown) return undefined;

    for (const plan of jobs) {
      if (!(plan.key in result.jobs)) continue;
      const info = result.jobs[plan.key];
      this.recordPlanKeyMapping(plan.key, info.id);
      const fifoKey = `${plan.documentId}:${plan.scope}:${plan.branch}`;
      this.lastEnqueuedJobIdByKey.set(fifoKey, info.id);
    }

    return { items, result };
  }

  /** Each item awaits its own job, so one deferred load holds no other. */
  private async resolveInboxBatch(enqueued: InboxBatchEnqueued): Promise<void> {
    await Promise.all(
      enqueued.items.map(({ remote, syncOp }) =>
        this.resolveInboxItem(remote, syncOp, enqueued.result),
      ),
    );
  }

  private async resolveInboxItem(
    remote: Remote,
    syncOp: SyncOperation,
    result: BatchLoadResult,
  ): Promise<void> {
    if (!(syncOp.jobId in result.jobs)) {
      this.logger.error(
        "Job key missing from batch load result (@remote, @documentId, @jobId)",
        remote.meta.name,
        syncOp.documentId,
        syncOp.jobId,
      );
      const error = new ChannelError(
        ChannelErrorSource.Inbox,
        new Error(`Job key '${syncOp.jobId}' missing from batch load result`),
      );
      syncOp.failed(error);
      remote.channel.deadLetter.add(syncOp);
      remote.channel.inbox.remove(syncOp);
      return;
    }
    const jobInfo = result.jobs[syncOp.jobId];

    let completedJobInfo;
    try {
      completedJobInfo = await this.awaiter.waitForJob(
        jobInfo.id,
        this.abortController.signal,
      );
    } catch (error) {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- isShutdown may change during await
      if (this.isShutdown) return;
      const err = error instanceof Error ? error : new Error(String(error));
      if (carriesMarker(syncOp)) {
        this.retryMarker(remote, syncOp, err.message);
        return;
      }
      syncOp.failed(new ChannelError(ChannelErrorSource.Inbox, err));
      remote.channel.deadLetter.add(syncOp);
      remote.channel.inbox.remove(syncOp);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- isShutdown may change during await
    if (this.isShutdown) return;

    let resolved = false;
    if (completedJobInfo.status !== JobStatus.FAILED) {
      syncOp.executed();
      if (carriesMarker(syncOp)) this.tombstone(syncOp.documentId);
      resolved = true;
    } else if (isPurgedFailure(completedJobInfo.error, syncOp.documentId)) {
      this.tombstone(syncOp.documentId);
      syncOp.executed();
      resolved = true;
    } else if (
      carriesMarker(syncOp) &&
      !isRefusedMarker(completedJobInfo.error)
    ) {
      this.retryMarker(
        remote,
        syncOp,
        completedJobInfo.error?.message || "Unknown error",
      );
      return;
    } else {
      syncOp.failed(this.inboxFailure(syncOp, completedJobInfo.error));
      remote.channel.deadLetter.add(syncOp);
    }

    remote.channel.inbox.remove(syncOp);

    if (resolved) {
      await this.dropRequeuedDeadLetter(syncOp.id, remote.meta.name);
    }
  }

  /**
   * The dead letter for a load job the executor failed.
   *
   * The classification is passed explicitly because it cannot be recovered
   * downstream: the wrapper carries the failure's message, not the failure, so
   * deriving it from the wrapper's own name would classify every one of these
   * as unclassified and quarantine the document. A held auth operation must
   * keep syncing, because reconciling the two policies needs the traffic a
   * quarantine would stop.
   */
  private inboxFailure(
    syncOp: SyncOperation,
    error: ErrorInfo | undefined,
  ): ChannelError {
    const message = error?.message || "Unknown error";
    return new ChannelError(
      ChannelErrorSource.Inbox,
      new Error(`Failed to apply operations: ${message}`),
      carriesMarker(syncOp)
        ? "MARKER_REFUSED"
        : classifyJobFailure(error?.name ?? "Error"),
    );
  }

  /**
   * Where the next outbox derivation starts: at the evicted floor when there is
   * room to take those entries back, and at the caller's cursor otherwise.
   *
   * The floor is forgotten as it is folded in. If the refill overflows again the
   * eviction records a new one, and if it does not, the entries are queued and
   * the outbox itself holds the cursor down.
   */
  private refillOrdinal(remote: Remote, ackOrdinal: number): number {
    const floor = this.evictedOutboxFloors.get(remote.meta.name);
    if (floor === undefined) {
      return ackOrdinal;
    }

    if (
      this.outboxOperationCount(remote) >=
      this.config.maxHeldOperationsPerRemote
    ) {
      return ackOrdinal;
    }

    this.evictedOutboxFloors.delete(remote.meta.name);
    return Math.min(ackOrdinal, floor - 1);
  }

  /**
   * Evicts the newest entries of an outbox that has grown past its bound.
   *
   * Only entries that have never been taken up for transport are eligible, which
   * is what makes this a bound on withheld work rather than a way to drop
   * something already in flight. One entry is always kept, so an outbox whose
   * first entry is larger than the whole cap still makes progress.
   */
  private evictPastOutboxBound(remote: Remote): void {
    const cap = this.config.maxHeldOperationsPerRemote;
    const queued = remote.channel.outbox.items
      .filter((syncOp) => syncOp.status === SyncOperationStatus.Unknown)
      .sort((a, b) => firstOrdinalOf(a) - firstOrdinalOf(b));

    let kept = 0;
    let cut = queued.length;
    for (let i = 0; i < queued.length; i++) {
      const size = queued[i].operations.length;
      if (i > 0 && kept + size > cap) {
        cut = i;
        break;
      }
      kept += size;
    }

    const evicted = queued.slice(cut);
    if (evicted.length === 0) {
      return;
    }

    const floor = firstOrdinalOf(evicted[0]);
    const known = this.evictedOutboxFloors.get(remote.meta.name);
    this.evictedOutboxFloors.set(
      remote.meta.name,
      known === undefined ? floor : Math.min(known, floor),
    );

    const staleMs = this.stalePollAgeMs(remote);
    if (staleMs !== undefined) {
      let held = kept;
      for (const syncOp of evicted) {
        held += syncOp.operations.length;
      }

      // emitBatches evicts once per page, so a large backfill reaches here
      // repeatedly; the decision and its log belong to the first.
      if (!this.prunePending.has(remote.meta.name)) {
        this.prunePending.add(remote.meta.name);
        this.logger.warn(
          "Outbox for @RemoteName (@Collection) is past its bound of @Cap operations holding @Held, and it has not been polled for @StaleMs ms; marking the channel for removal once this derivation ends",
          remote.meta.name,
          remote.meta.collectionId.key,
          cap,
          held,
          staleMs,
        );
      }
    } else {
      this.logger.warn(
        "Outbox for @RemoteName is past its bound of @Cap operations; evicting @Count entries from ordinal @Floor, to be derived again once it drains",
        remote.meta.name,
        cap,
        evicted.length,
        floor,
      );
    }

    remote.channel.outbox.remove(...evicted);
  }

  /**
   * How long a served remote's holder has been silent, if past the window.
   *
   * The channel is asked, rather than its config inspected: SyncManager serves
   * and subscribes with the same interface, both kinds report lastSuccessUtcMs,
   * and the caller-supplied channelConfig.type is a free-form string the
   * factories do not read -- so neither could tell a dead served channel from a
   * client whose switchboard is merely unreachable. Only a channel that claims
   * a holder by reporting when it last heard from one can be removed for that
   * holder's silence; a channel that reports nothing (or 0) is never pruned.
   *
   * For a last poll heard by an earlier process, silence counts from this
   * process's start: no holder could poll while it was down.
   */
  private stalePollAgeMs(remote: Remote): number | undefined {
    const last = remote.channel.lastHolderPollUtcMs();
    if (last === undefined || last <= 0) {
      return undefined;
    }

    const since = this.restoredPolls.get(remote.meta.name) ?? last;
    const age = Date.now() - since;
    return age >= this.config.staleRemotePollWindowMs ? age : undefined;
  }

  /**
   * Removes the remotes marked stale during eviction.
   *
   * Removing a remote that a derivation is still iterating would pull its
   * mailboxes out from under it, so a drain that arrives during one is deferred
   * rather than run; the last derivation to finish re-arms it.
   */
  private drainPrunes(): Promise<void> {
    if (this.derivingOutboxes > 0) {
      this.pruneDrainDeferred = true;
      return Promise.resolve();
    }

    const next = this.pruneChain.then(async () => {
      if (this.isShutdown) return;
      for (const name of [...this.prunePending]) {
        // Taken again per remote rather than once on the way in: this body
        // runs behind the chain and across the awaits of each removal, so a
        // derivation can have started since. From here to the `removing` mark
        // inside remove() nothing yields, which is what closes the window.
        if (this.derivingOutboxes > 0) {
          this.pruneDrainDeferred = true;
          return;
        }

        this.prunePending.delete(name);
        const remote = this.remotes.get(name);
        if (!remote) continue;

        // The mark was made mid-derivation and is acted on after it. A poll in
        // between is the holder saying it is still there -- and a first poll is
        // slow precisely when the outbox is huge, which is the state that
        // marked it -- so the decision is taken again here, against now.
        if (this.stalePollAgeMs(remote) === undefined) {
          this.logger.info(
            "Stale removal of @name revoked: its holder polled while the outbox was being derived",
            name,
          );
          continue;
        }

        try {
          await this.remove(name);
        } catch (error) {
          this.logger.error(
            "Failed to remove stale remote (@name, @error)",
            name,
            error instanceof Error ? error.message : String(error),
          );
        }
      }
    });
    this.pruneChain = next.catch(() => {});
    return next;
  }

  /**
   * Removes the served remotes whose holder has been gone past the retention.
   * Returns their names.
   */
  async removeUnusedRemotes(): Promise<string[]> {
    const removed: string[] = [];
    if (this.config.unusedRemoteRetentionMs <= 0) return removed;
    for (const remote of [...this.remotes.values()]) {
      if (this.isShutdown) break;
      if (!this.isUnused(remote)) continue;
      const { name, collectionId } = remote.meta;
      try {
        if (await this.owesPurge(remote)) {
          this.logger.info(
            "Keeping unused remote @name: it has not confirmed a purge",
            name,
          );
          continue;
        }
        // Its holder may have polled, or work begun, during the read. From here
        // to the `removing` mark inside remove() nothing yields.
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- changes during the await
        if (this.isShutdown || !this.isUnused(remote)) continue;
        await this.remove(name);
        removed.push(name);
        this.logger.info(
          "Removed remote @name (@Collection): its holder has not polled within the retention",
          name,
          collectionId.key,
        );
      } catch (error) {
        this.logger.warn(
          "Failed to remove unused remote @name; the next sweep tries again: @error",
          name,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return removed;
  }

  /** Unpolled past the retention, with nothing received that is still in work. */
  private isUnused(remote: Remote): boolean {
    const { channel } = remote;
    const name = remote.meta.name;
    if (!channel.onHolderPoll) return false;
    const last = channel.lastHolderPollUtcMs();
    if (last === undefined || last <= 0) return false;
    if (Date.now() - last < this.config.unusedRemoteRetentionMs) return false;
    return (
      this.remotes.get(name) === remote &&
      !this.removing.has(name) &&
      !this.waking.has(name) &&
      !this.backfillAbortControllers.has(name) &&
      this.derivingOutboxes === 0 &&
      channel.inbox.items.length === 0 &&
      // A dead letter holds the only copy here of what its client sent.
      channel.deadLetter.items.length === 0 &&
      (this.receivedMarkers.get(name)?.size ?? 0) === 0 &&
      this.markerWritesOf([name]).length === 0
    );
  }

  /**
   * Whether removing this remote would hide a purge it never confirmed: without
   * its row, whoever asks {@link pendingDelivery} sees nobody left to wait for.
   * Without a way to tell, it counts as owed.
   */
  private async owesPurge(remote: Remote): Promise<boolean> {
    if (!this.purges?.owedBy) return true;
    const { name, collectionId } = remote.meta;
    const cursor = await this.cursorStorage.get(name, "outbox");
    return this.purges.owedBy(name, collectionId.key, cursor.cursorOrdinal);
  }

  private outboxOperationCount(remote: Remote): number {
    let count = 0;
    for (const syncOp of remote.channel.outbox.items) {
      count += syncOp.operations.length;
    }
    return count;
  }

  /**
   * Derives this remote's outbox, holding off prunes for the duration.
   *
   * A backfill elsewhere can finish at any await in here and drain the prunes
   * it marked; the count is what keeps that drain from removing the remote this
   * call is still adding to.
   */
  private async updateOutbox(
    remote: Remote,
    ackOrdinal: number,
    mode: OutboxMode = OutboxMode.Backfill,
    signal?: AbortSignal,
  ): Promise<void> {
    this.derivingOutboxes++;
    try {
      await this.deriveOutbox(remote, ackOrdinal, mode, signal);
    } finally {
      this.derivingOutboxes--;
      if (this.derivingOutboxes === 0 && this.pruneDrainDeferred) {
        this.pruneDrainDeferred = false;
        void this.drainPrunes();
      }
    }
  }

  private emitBatches(
    remote: Remote,
    operations: OperationWithContext[],
    mode: OutboxMode,
    chain: EmitChain,
  ): void {
    operations = operations.filter(
      (op) =>
        isPurgeMarker(op) || !this.purgedDocumentIds.has(op.context.documentId),
    );
    if (operations.length === 0) {
      return;
    }

    const batches = batchOperationsByDocument(operations);

    const syncOps: SyncOperation[] = [];
    for (const batch of batches) {
      const jobId = crypto.randomUUID();
      const prevJobId = chain.lastJobByDoc.get(batch.documentId);

      const deps: string[] = [];
      if (prevJobId) deps.push(prevJobId);
      if (
        mode === OutboxMode.BatchTriggered &&
        chain.prevChainJobId &&
        chain.prevChainJobId !== prevJobId
      ) {
        deps.push(chain.prevChainJobId);
      }

      const syncOp = new SyncOperation(
        crypto.randomUUID(),
        jobId,
        deps,
        remote.meta.name,
        batch.documentId,
        [batch.scope],
        batch.branch,
        batch.operations,
      );
      syncOp.awaitingPush = mode === OutboxMode.Release;

      syncOps.push(syncOp);
      chain.lastJobByDoc.set(batch.documentId, jobId);
      if (mode === OutboxMode.BatchTriggered) chain.prevChainJobId = jobId;
    }

    remote.channel.outbox.add(...syncOps);
    this.evictPastOutboxBound(remote);
  }

  private async deriveOutbox(
    remote: Remote,
    ackOrdinal: number,
    mode: OutboxMode,
    signal?: AbortSignal,
  ): Promise<void> {
    const composedSignal = signal
      ? AbortSignal.any([signal, this.abortController.signal])
      : this.abortController.signal;

    const startOrdinal = this.refillOrdinal(remote, ackOrdinal);
    const throughOrdinal = this.watermark.settledThrough;
    let maxOrdinal = startOrdinal;
    const chain: EmitChain = { lastJobByDoc: new Map() };
    const sinceTimestamp = remote.meta.options.sinceTimestampUtcMs;

    const emitBatches = (operations: OperationWithContext[]): void =>
      this.emitBatches(remote, operations, mode, chain);

    let page = await this.operationIndex.find(
      remote.meta.collectionId.key,
      startOrdinal,
      {
        excludeSourceRemote: remote.meta.name,
        throughOrdinal,
      },
      undefined,
      composedSignal,
    );

    let carry: OperationWithContext[] = [];

    let hasMore: boolean;
    do {
      if (composedSignal.aborted) {
        return;
      }
      for (const entry of page.results) {
        maxOrdinal = Math.max(maxOrdinal, entry.ordinal ?? 0);
      }

      let operations = page.results.map((entry) =>
        toOperationWithContext(entry),
      );

      if (carry.length > 0) {
        operations = [...carry, ...operations];
        carry = [];
      }

      // Before any filter judges it, so each judges the id as purged.
      for (const op of operations) {
        if (isPurgeMarker(op)) this.tombstone(op.context.documentId);
      }
      operations = operations.filter(
        (op) =>
          isPurgeMarker(op) ||
          !this.purgedDocumentIds.has(op.context.documentId),
      );

      if (sinceTimestamp && sinceTimestamp !== "0") {
        operations = operations.filter(
          (op) =>
            isPurgeMarker(op) || op.operation.timestampUtcMs >= sinceTimestamp,
        );
      }
      operations = filterForRemote(operations, remote.meta.filter);
      operations = operations.filter(
        (op) =>
          isPurgeMarker(op) ||
          !this.quarantinedDocumentIds.has(op.context.documentId),
      );
      if (this.gates(remote)) {
        operations = await this.gateOutbound(remote, operations);
      }

      hasMore = !!page.next;

      if (operations.length > 0) {
        // Which documents this page creates. A creation is always in the
        // `document` scope (document-action-handler.ts:346), and every other
        // scope's run for that document needs it to exist first.
        const created = new Set<string>();
        for (const entry of operations) {
          if (entry.operation.action.type === "CREATE_DOCUMENT") {
            created.add(entry.context.documentId);
          }
        }

        operations.sort((a, b) => {
          if (a.context.documentId !== b.context.documentId) {
            return a.context.documentId < b.context.documentId ? -1 : 1;
          }
          if (a.context.scope !== b.context.scope) {
            // Scope is otherwise compared as a raw string, so `auth` sorted
            // ahead of the `document` run that creates it -- and emitBatches
            // turns emission order into a dependency through lastJobByDoc, so
            // the creation was emitted depending on an operation for a
            // document that did not exist yet. The receiver defers that
            // operation until a CREATE_DOCUMENT for the id lands, which is the
            // job queued behind it, and neither side moves.
            //
            // Only the creating run is hoisted. Ordering the scopes against
            // each other generally is a separate question with its own
            // answers elsewhere (comparePositions gives `auth` a timestamp
            // tie), and grouping by scope at all is what keeps a page's
            // batches few -- serving a document's operations in index order
            // splits it into a batch per scope change.
            if (created.has(a.context.documentId)) {
              if (a.context.scope === "document") return -1;
              if (b.context.scope === "document") return 1;
            }
            return a.context.scope < b.context.scope ? -1 : 1;
          }
          return a.context.ordinal - b.context.ordinal;
        });

        if (hasMore) {
          const split = splitTrailingSameTimestampRun(operations);
          carry = split.carry;
          emitBatches(split.emit);
        } else {
          emitBatches(operations);
        }
      }

      if (hasMore) {
        page = await page.next!();
      }
    } while (hasMore);

    if (carry.length > 0) {
      emitBatches(carry);
    }

    remote.channel.outbox.advanceOrdinal(maxOrdinal);
    const name = remote.meta.name;
    if (this.evictedOutboxFloors.has(name)) {
      this.derivedThrough.delete(name);
    } else {
      this.derivedThrough.set(
        name,
        Math.max(this.derivedThrough.get(name) ?? -1, throughOrdinal),
      );
    }
  }
}
