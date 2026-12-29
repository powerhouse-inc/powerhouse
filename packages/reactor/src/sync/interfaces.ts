import type { PeerManifest } from "@powerhousedao/shared/document-model";
import type {
  DriveCollectionId,
  IOperationIndex,
} from "../cache/operation-index-types.js";
import type { ShutdownStatus } from "../shared/types.js";
import type { ISyncCursorStorage } from "../storage/interfaces.js";
import type { IMailbox } from "./mailbox.js";
import type { SyncOperation } from "./sync-operation.js";
import type { IPeerAgreement } from "./peer-agreement.js";
import type {
  SyncStatus,
  SyncStatusChangeCallback,
} from "./sync-status-tracker.js";
import type {
  ChannelConfig,
  ConnectionStateSnapshot,
  RemoteFilter,
  RemoteOptions,
  RemotePeer,
  SyncHold,
  SyncResult,
} from "./types.js";

/**
 * Represents a bidirectional synchronization channel between two reactor instances.
 *
 * A channel manages three mailboxes:
 * - inbox: Sync operations received from the remote that need to be applied locally
 * - outbox: Sync operations to be sent to the remote
 * - deadLetter: Sync operations that failed and cannot be retried
 */
export type ConnectionStateChangeCallback = (
  snapshot: ConnectionStateSnapshot,
) => void;

export interface IChannel {
  /**
   * Mailbox containing sync operations received from the remote that need to be applied locally.
   * Consumers should register callbacks via onAdded to process incoming sync operations.
   */
  inbox: IMailbox;

  /**
   * Mailbox containing sync operations that need to be sent to the remote.
   * The channel is responsible for transporting these sync operations and handling ACKs.
   */
  outbox: IMailbox;

  /**
   * Mailbox containing sync operations that failed and cannot be retried.
   * These sync operations require manual intervention or should be logged for debugging.
   */
  deadLetter: IMailbox;

  /**
   * Initializes the channel asynchronously.
   * For remote channels, this typically involves registering the channel on the remote server.
   * Must be called after construction before the channel is used.
   */
  init(): Promise<void>;

  /**
   * Shuts down the channel and prevents further operations.
   */
  shutdown(): Promise<void>;

  /**
   * Returns the current connection state snapshot.
   */
  getConnectionState(): ConnectionStateSnapshot;

  /**
   * Registers a callback that fires when the connection state changes.
   * It also fires when a pull first succeeds, or when paging starts or ends, even if the state stays "connected".
   * Returns an unsubscribe function.
   */
  onConnectionStateChange(callback: ConnectionStateChangeCallback): () => void;

  /**
   * Fires a single pull cycle on demand. For Manual poll-behavior remotes this is the
   * mechanism for syncing without enabling background polling. A push waiting for its
   * retry is sent at once too. Implementations that do
   * not poll (e.g. push-only response channels) should treat this as a no-op.
   */
  triggerPull(): void;

  /**
   * Records that this channel's holder just interacted with it.
   *
   * Only a served channel has a holder to hear from; a channel that polls a
   * remote itself should treat this as a no-op, as with triggerPull.
   */
  notePoll(): void;

  /**
   * When this channel's holder last interacted with it, if it has one.
   *
   * A channel that polls a remote itself reports undefined: the only liveness
   * it knows is the remote's, which says nothing about whether anyone still
   * wants what this replica holds for it. Reporting a timestamp is the
   * channel's own claim that it serves a holder, and is what makes it
   * eligible to be removed when that holder goes silent.
   */
  lastHolderPollUtcMs(): number | undefined;

  /**
   * Read on every handshake, so the peer always hears the current manifest.
   * A channel without it never announces, and its peer sees a silent peer.
   */
  setLocalManifest?(provider: () => PeerManifest): void;

  /**
   * Fires when the peer's manifest changes; null for a silent peer. A channel
   * whose peer announces through the sync manager, or that omits this, never
   * fires.
   */
  onPeerManifest?(callback: PeerManifestListener): () => void;

  /** Hears the remote's next report of this refused marker again. */
  forgetMarkerRefusal?(documentId: string, branch: string): void;
}

/**
 * `undelivered`: outbox items the channel sent that the peer never received,
 * to be judged as unsent. The channel awaits the listener before sending more.
 */
export type PeerManifestListener = (
  manifest: PeerManifest | null,
  undelivered?: readonly SyncOperation[],
) => void | Promise<void>;

/**
 * Factory for creating channel instances.
 *
 * Different channel implementations (InternalChannel, GqlChannel, etc.) will have
 * their own factories that implement this interface.
 */
export interface IChannelFactory {
  /** The `ChannelConfig.type`s this factory builds; absent when it does not say. */
  readonly channelTypes?: readonly string[];

  /**
   * Creates a new channel instance with the given configuration.
   *
   * @param remoteId - Unique identifier for the remote
   * @param remoteName - Name of the remote
   * @param config - Channel configuration including type and parameters
   * @param cursorStorage - Storage for persisting synchronization cursors
   * @param collectionId - Collection ID to synchronize
   * @param filter - Filter to apply to operations
   * @param operationIndex - Operation index for querying timestamps
   * @param options - Remote-level options (e.g. pollBehavior). May be omitted; implementations should default sensibly.
   * @returns A new channel instance
   */
  instance(
    remoteId: string,
    remoteName: string,
    config: ChannelConfig,
    // TODO: remove from the interface -- currently this is created inside of the builder
    cursorStorage: ISyncCursorStorage,
    collectionId: DriveCollectionId,
    filter: RemoteFilter,
    // TODO: remove from the interface -- currently this is created inside of the builder
    operationIndex: IOperationIndex,
    options?: RemoteOptions,
  ): IChannel;
}

/**
 * Represents a configured remote with an active channel.
 *
 * A remote defines what to synchronize (collectionId, filter) and how to synchronize it (channel).
 * The remote name is used as a unique identifier across the system.
 */
// Cloneable definition of a remote, separated from the live channel so it can
// cross a worker boundary as-is.
export type RemoteMeta = {
  id: string;
  name: string;
  collectionId: DriveCollectionId;
  channelConfig: ChannelConfig;
  filter: RemoteFilter;
  options: RemoteOptions;
  /** Undefined: the peer has not been heard from. */
  peer?: RemotePeer;
};

// A configured remote: cloneable `meta` plus the live `channel`.
export type Remote = {
  meta: RemoteMeta;
  channel: IChannel;
};

/**
 * Orchestrates all synchronization activity for a reactor instance.
 */
export interface ISyncManager {
  /**
   * Starts the synchronization manager.
   *
   * This recreates all remotes from storage and prepares channels for synchronization.
   * Each remote's channel will begin processing its inbox/outbox mailboxes.
   *
   * @returns Promise that resolves when the manager is started
   */
  startup(): Promise<void>;

  /**
   * Shuts down the synchronization manager.
   *
   * This stops all channels, flushes pending operations, and releases resources.
   * The shutdown status indicates whether the system was cleanly shut down.
   *
   * @returns Status object with shutdown information
   */
  shutdown(): ShutdownStatus;

  /**
   * Gets a remote by name.
   *
   * @param name - The name of the remote
   * @returns The remote
   * @throws Error if the remote does not exist
   */
  getByName(name: string): Remote;

  /**
   * Gets a remote by ID.
   *
   * @param id - The ID of the remote
   * @returns The remote
   * @throws Error if the remote does not exist
   */
  getById(id: string): Remote;

  /**
   * Adds a new remote and starts its channel.
   *
   * The remote configuration is persisted to storage and a channel is created
   * using the appropriate factory. The channel begins processing immediately.
   *
   * @param name - Unique name for the remote
   * @param collectionId - Collection ID to synchronize
   * @param channelConfig - Configuration for the channel type and parameters
   * @param filter - Optional filter for operations (defaults to no filtering)
   * @param options - Optional remote configuration options
   * @param id - Optional ID for the remote (generated if not provided)
   * @param peer - The peer's manifest when it announced one on creation;
   *   null for a silent peer, undefined when not yet heard
   * @returns Promise that resolves with the created remote
   * @throws Error if a remote with this name already exists, or another add
   *   or a remove of the name is still writing or deleting its record
   */
  add(
    name: string,
    collectionId: DriveCollectionId,
    channelConfig: ChannelConfig,
    filter?: RemoteFilter,
    options?: RemoteOptions,
    id?: string,
    peer?: PeerManifest | null,
  ): Promise<Remote>;

  /** Records what a remote's peer announced; null for a silent peer. */
  setPeerManifest(id: string, manifest: PeerManifest | null): Promise<void>;

  /** What this reactor announces to its peers. */
  localManifest(): PeerManifest;

  /** Documents held back from remotes whose peers cannot run them. */
  listHolds(filter?: {
    remoteName?: string;
    documentId?: string;
  }): Promise<SyncHold[]>;

  /** Agreement over every persisted remote, live or not. */
  agreement(): IPeerAgreement;

  /**
   * Binds a remote to an address, so only that address may poll it.
   *
   * This is adoption, not configuration: a channel created anonymously is
   * unbound and serves whatever an anonymous subject may read, and the first
   * authenticated subject to poll it claims it. Binding an already-bound remote
   * to a different address is refused rather than allowed to steal it.
   *
   * @param id - The id of the remote to bind
   * @param boundAddress - The address that henceforth owns the channel
   * @throws Error if the remote does not exist, or is bound to another address
   */
  bindRemote(id: string, boundAddress: string): Promise<void>;

  /**
   * Settles once the named remotes' received markers are stored, or every
   * remote's when none are named; rejects if a write failed. A push is
   * answered after it.
   */
  receiptsStored?(remoteNames?: Iterable<string>): Promise<void>;

  /**
   * Triggers a one-shot pull for the named remote. Useful for Manual poll-behavior
   * remotes, where the channel is registered but does not poll on a schedule.
   *
   * @param name - The name of the remote
   * @throws Error if the remote does not exist
   */
  triggerPull(name: string): void;

  /**
   * Removes a remote and stops its channel. Also removes a stored remote that
   * has no channel: one whose first contact or startup failed with its record
   * kept, which `list()` leaves out and `ISyncInspector.inspectRemotes()`
   * shows as `unconnected`.
   *
   * The remote configuration and cursors are removed from storage and the channel is shut down.
   * Any pending sync operations in the channel's mailboxes will be processed before shutdown.
   * The name stays taken until its rows are gone, so an `add` of it meanwhile is refused.
   *
   * @param name - The name of the remote to remove
   * @returns Promise that resolves when the remote is removed
   * @throws Error if no remote of that name exists, connected or not; if it is
   *   being reset; if an add of it is still writing its record; or, for one
   *   without a channel, if another remove of it is under way
   */
  remove(name: string): Promise<void>;

  /** Settles once no reset of the remote is running or queued; never rejects. */
  resetSettled?(name: string): Promise<void>;

  /**
   * Lists all configured remotes.
   *
   * @returns Array of all remotes
   */
  list(): Remote[];

  /**
   * Waits for sync operations for a job to complete.
   * Resolves when SYNC_SUCCEEDED is emitted.
   * Rejects when SYNC_FAILED is emitted.
   *
   * @param jobId - The job id to wait for
   * @param signal - Optional abort signal
   * @returns The sync result
   */
  waitForSync(jobId: string, signal?: AbortSignal): Promise<SyncResult>;

  /**
   * Gets the current sync status for a document.
   *
   * @param documentId - The document ID to check
   * @returns The sync status, or undefined if the document has never been tracked
   */
  getSyncStatus(documentId: string): SyncStatus | undefined;

  /**
   * Registers a callback that fires when a document's sync status changes.
   *
   * @param callback - Called with (documentId, newStatus) on each transition
   * @returns Unsubscribe function
   */
  onSyncStatusChange(callback: SyncStatusChangeCallback): () => void;
}

/** Repair levers for one remote's sync state; each is safe to repeat. */
export interface ISyncAdmin {
  /** Rebuilds the channel from cursor storage; never drops the remote's record. */
  resetChannel(remoteName: string): Promise<void>;

  /** Retries a dead letter; its document's quarantine lifts once none remain. */
  requeueDeadLetter(remoteName: string, id: string): Promise<void>;

  /**
   * Drops a dead-lettered operation from the mailbox and from storage; a no-op
   * for an id that is not this remote's.
   */
  clearDeadLetter(remoteName: string, id: string): Promise<void>;
}
