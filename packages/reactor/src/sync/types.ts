import type {
  HoldReason,
  OperationWithContext,
  PeerCapability,
  PeerCapabilityFlags,
  PeerManifest,
} from "@powerhousedao/shared/document-model";
import type { DriveCollectionId } from "../cache/operation-index-types.js";

export enum ChannelScheme {
  CONNECT = "connect",
  SWITCHBOARD = "switchboard",
}

/**
 * Dynamic JWT token handler for generating authentication tokens per-request.
 * Called with the target URL to enable audience-specific tokens (aud claim).
 * Returns undefined if no authentication is available (e.g., user not logged in).
 */
export type JwtHandler = (url: string) => Promise<string | undefined>;

/** A remote that refused this reactor's caller: the HTTP status, and the door's reason when it gave one. */
export type SyncRefusal = {
  status: 401 | 403;
  /** `expired`, `withdrawn-here`, `not-registered`, ... */
  reason?: string;
};

/**
 * Told when a remote refuses a channel's request (HTTP 401 or 403), with the
 * remote's GraphQL URL: the app's place to drop a refused credential or show
 * its sign-in. Called once per refused request; it must not throw.
 */
export type SyncRefusalHandler = (url: string, refusal: SyncRefusal) => void;

/**
 * Controls how a remote drives its polling schedule.
 * - `Auto` (default): the channel runs the configured interval timer in the background.
 * - `Manual`: the channel registers and connects but never ticks on its own.
 *   Callers must invoke ISyncManager.triggerPull(name) to fetch.
 */
export enum PollBehavior {
  Auto = "auto",
  Manual = "manual",
}

/**
 * Whether a remote outlives the process that added it.
 *
 * A `Session` remote's transport is a live object of this session, such as a
 * brokered `MessagePort`. Its record is written like any other, so its cursors,
 * holds and dead letters have a parent row, and the next `startup()` removes
 * it instead of rehydrating it.
 */
export enum RemotePersistence {
  Durable = "durable",
  Session = "session",
}

export type RemoteOptions = {
  /**
   * Stringified UTC timestamp (ms). When set and not `"0"`, outbox operations older
   * than this value are excluded. `"0"` and `undefined` are equivalent and disable
   * the filter, syncing from the beginning of history.
   */
  sinceTimestampUtcMs?: string;
  /** Defaults to {@link RemotePersistence.Durable}. */
  persistence?: RemotePersistence;
  /**
   * Polling cadence for this remote. Defaults to `PollBehavior.Auto` when omitted.
   */
  pollBehavior?: PollBehavior;
  /**
   * The address this channel belongs to, once one has claimed it.
   *
   * Undefined is unbound and adoptable: a channel created anonymously, or one
   * that predates binding. The first authenticated subject to poll or touch it
   * takes it, and from then on it answers to that address alone. There is no
   * sentinel for "anonymous" -- an anonymous holder is exactly one that has not
   * claimed the channel.
   */
  boundAddress?: string;
  /**
   * Makes `add` forget a drive that was deleted in this reactor, so that it
   * arrives again from the remote and its deletion is not sent there. For a
   * client whose deletion of a drive means "not here any more"; a server hands
   * its deletions on, so it leaves this out. Not stored.
   */
  forgetRemovedDrive?: boolean;
};

export type RemoteFilter = {
  documentId: string[];
  scope: string[];
  branch: string;
};

export type RemoteCursor = {
  remoteName: string;
  cursorType: string;
  cursorOrdinal: number;
  lastSyncedAtUtcMs?: number;
};

export type ChannelMeta = {
  id: string;
};

export type SyncEnvelopeType = "operations" | "ack";

export type SyncEnvelope = {
  type: SyncEnvelopeType;
  channelMeta: ChannelMeta;
  operations?: OperationWithContext[];
  cursor?: RemoteCursor;
  key?: string;
  dependsOn?: string[];
};

export enum SyncOperationStatus {
  Unknown = -1,
  TransportPending = 0,
  ExecutionPending = 1,
  Applied = 2,
  Error = 3,
}

export enum ChannelErrorSource {
  None = "none",
  Channel = "channel",
  Inbox = "inbox",
  Outbox = "outbox",
}

export type SyncOperationErrorType =
  | "SIGNATURE_INVALID"
  | "HASH_MISMATCH"
  | "LIBRARY_ERROR"
  | "MISSING_OPERATIONS"
  | "EXCESSIVE_SHUFFLE"
  | "GRACEFUL_ABORT"
  /**
   * An arriving auth operation did not exceed the local auth head. Exempt from
   * quarantine, because reconciling the two policies needs the traffic a
   * quarantine would stop.
   */
  | "AUTH_TIMESTAMP_NOT_MONOTONIC"
  /** The document requires a protocol version this reactor does not run. */
  | "UNSUPPORTED_PROTOCOL"
  /** A peer wrote into a document at a version it does not announce. */
  | "PEER_PROTOCOL_UNSUPPORTED"
  /** An arriving operation carried a timestamp that is not an ISO-8601 instant. */
  | "INVALID_TIMESTAMP"
  /** The document was purged here; its operations are dropped, not kept. */
  | "DOCUMENT_PURGED"
  /** A purge's precondition failed; the document itself is unaffected. */
  | "PURGE_PRECONDITION"
  /** A peer sent a reserved action type as a regular write. */
  | "RESERVED_ACTION"
  /** A peer's purge marker was refused; the document keeps syncing. */
  | "MARKER_REFUSED"
  /** No classification applies, including rows written before the field. */
  | "UNCLASSIFIED";

export type ChannelHealth = {
  state: "idle" | "running" | "error";
  lastSuccessUtcMs?: number;
  lastFailureUtcMs?: number;
  failureCount: number;
};

export type ConnectionState =
  | "connecting"
  | "connected"
  | "disconnected"
  | "reconnecting"
  | "error";

export type ConnectionStateSnapshot = {
  state: ConnectionState;
  failureCount: number;
  lastSuccessUtcMs: number;
  lastFailureUtcMs: number;
  pushBlocked: boolean;
  pushFailureCount: number;
  receivingPages: boolean;
  /** Latest error was the remote rejecting the caller as unauthenticated
   * (401/403 or Forbidden GraphQL error). Only meaningful while state="error". */
  requiresAuth: boolean;
  /** Times in a row the remote refused to serve the caller, each with a fresh
   * token; 0 again after a successful poll. One may pass by itself. Absent on a
   * channel that does not count them. */
  authRefusalCount?: number;
};

export type ConnectionStateChangedEvent = {
  remoteName: string;
  remoteId: string;
  previous: ConnectionState;
  current: ConnectionState;
  snapshot: ConnectionStateSnapshot;
};

export type RemoteStatus = {
  push: ChannelHealth;
  pull: ChannelHealth;
};

export type ChannelConfig = {
  type: string;
  parameters: Record<string, unknown>;
};

/** What this reactor announces, and the flags its support is a function of. */
export type LocalPeer = {
  capabilities: readonly PeerCapability[];
  flags: PeerCapabilityFlags;
  /** The signer's did:key, when configured. */
  appKey?: string;
  /** The manifest's start sequence; defaults to the process start time. */
  sequence?: number;
  /** A document's protocolVersions; undefined when it is not stored here. */
  protocolVersionsOf?: (
    documentId: string,
    branch: string,
  ) => Promise<{ [protocol: string]: number } | undefined>;
  /** Drops a purged document from the host cache behind protocolVersionsOf. */
  forgetDocument?: (documentId: string) => void;
  /** Erases a deleted drive from this reactor alone. Absent where it cannot. */
  forgetDrive?: (driveId: string, branch: string) => Promise<void>;
  /** Why this reactor cannot run `documentType` at `versions` (refusalFor with its models). */
  modelRefusal?: (
    documentType: string,
    versions: { [protocol: string]: number },
  ) => { protocol: string; version: number } | undefined;
};

/** The tombstone index, as the sync manager reads it at startup. */
export type PurgeLookup = {
  listPurged(): Promise<string[]>;
};

/** What the peer announced, and when; a null manifest is a silent peer. */
export type RemotePeer = {
  manifest: PeerManifest | null;
  receivedAtUtcMs: number;
};

export type RemoteRecord = {
  id: string;
  name: string;
  collectionId: DriveCollectionId;
  channelConfig: ChannelConfig;
  filter: RemoteFilter;
  options: RemoteOptions;
  status: RemoteStatus;
  /** Undefined: the peer has not been heard from. */
  peer?: RemotePeer;
};

/**
 * Event types for sync lifecycle events.
 * These events track the sync progress of a job's operations to remotes.
 * Uses a separate namespace (20000 range) from ReactorEventTypes (10000 range).
 */
export const SyncEventTypes = {
  SYNC_PENDING: 20001,
  SYNC_SUCCEEDED: 20002,
  SYNC_FAILED: 20003,
  DEAD_LETTER_ADDED: 20004,
  CONNECTION_STATE_CHANGED: 20005,
  SYNC_HELD: 20006,
  SYNC_RELEASED: 20007,
  PURGE_REFUSED: 20008,
} as const;

/** A document held back from one remote because its peer cannot run it. */
export type SyncHold = {
  remoteName: string;
  documentId: string;
  branch: string;
  reason: HoldReason;
  heldAtUtcMs: number;
};

export type SyncHeldEvent = {
  remoteName: string;
  documentId: string;
  branch: string;
  reason: HoldReason;
};

/** A remote reported it could not apply a purged document's marker. */
export type SyncPurgeRefusedEvent = {
  remoteName: string;
  documentId: string;
  branch: string;
  errorMessage: string;
};

export type SyncReleasedEvent = {
  remoteName: string;
  documentId: string;
  branch: string;
};

/**
 * Event emitted when all SyncOperations for a job are queued in outboxes.
 */
export type SyncPendingEvent = {
  jobId: string;
  syncOperationCount: number;
  remoteNames: string[];
};

/**
 * Event emitted when all sync operations for a job succeed.
 */
export type SyncSucceededEvent = {
  jobId: string;
  syncOperationCount: number;
};

/**
 * Event emitted when at least one sync operation for a job fails.
 */
export type SyncFailedEvent = {
  jobId: string;
  successCount: number;
  failureCount: number;
  errors: Array<{
    remoteName: string;
    documentId: string;
    error: string;
  }>;
};

/**
 * Event emitted when a sync operation is moved to dead letter storage.
 */
export type DeadLetterAddedEvent = {
  id: string;
  jobId: string;
  remoteName: string;
  documentId: string;
  errorSource: ChannelErrorSource;
  errorType: SyncOperationErrorType;
};

/**
 * Status of a sync operation result.
 */
export type SyncResultStatus = "succeeded" | "failed";

/**
 * Error information for a failed sync operation to a specific remote.
 */
export type SyncResultError = {
  remoteName: string;
  documentId: string;
  error: string;
};

/**
 * Result of waiting for sync operations to complete for a job.
 * Returned by ISyncManager.waitForSync().
 */
export type SyncResult = {
  jobId: string;
  status: SyncResultStatus;
  syncOperationCount: number;
  successCount: number;
  failureCount: number;
  errors: SyncResultError[];
};
