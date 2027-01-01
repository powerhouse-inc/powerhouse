import type { IndexError } from "document-model";
import type { RejectedOperationOutcome } from "@powerhousedao/shared/document-model";
import type { JobInfo, SubmittedActionResult } from "../shared/types.js";
import type { RemoteFilter } from "../sync/types.js";

export type CorrelationId = string;

export type ErrorInfo = {
  indexError?: IndexError;
  name: string;
  message: string;
  stack?: string;
  cause?: ErrorInfo;
  /** The outcomes of the actions an error reports as not applied, such as a piece's ReactorActionsFailedError. */
  rejected?: (SubmittedActionResult & RejectedOperationOutcome)[];
};

export type RpcRequest = {
  k: "req";
  id: CorrelationId;
  method: string;
  args: unknown[];
  abortAt?: number;
};

export type RpcResponse = { k: "res"; id: CorrelationId; value: unknown };

export type RpcError = { k: "err"; id: CorrelationId; error: ErrorInfo };

/** Failed document subscribe; routed to the change-subscription registry. */
export type RpcSubError = { k: "sub-err"; id: CorrelationId; error: ErrorInfo };

/** Failed live query; routed to the live-query registry. */
export type RpcLiveError = {
  k: "live-err";
  id: CorrelationId;
  error: ErrorInfo;
};

export type RpcAbort = { k: "abort"; targetId: CorrelationId };

export type RpcSubscribe = {
  k: "sub";
  id: CorrelationId;
  search: unknown;
  view?: unknown;
};

export type RpcIndexEvent = {
  k: "index-event";
  id: CorrelationId;
  error?: IndexError;
};

export type RpcEvent = { k: "event"; id: CorrelationId; change: unknown };

export type RpcUnsub = { k: "unsub"; id: CorrelationId };

export type RpcNextPage = { k: "page"; id: CorrelationId; token: string };

// Bumped when the tab<->owner wire protocol changes incompatibly; a tab whose
// version differs from the owner's baseline is told to reload. Version 5
// requires an owner clock sample before a timed relational operation.
export const RPC_PROTOCOL_VERSION = 5;

/**
 * A write handle as a `write.*` method returns it over the wire: what
 * identifies the write. The tab rebuilds the stages and `document()` over the
 * read half (see rpc/write-handles.ts). `jobIds` is empty for a write that
 * needed no job.
 */
export type WireWriteHandle = {
  kind: "write-handle";
  receiptId?: string;
  jobId: string;
  jobIds: string[];
  documentId: string;
  branch: string;
  /** Present on a drive write that made or changed a node. */
  nodeId?: string;
};

/** A batch write handle over the wire: the accepted jobs and one handle per key. */
export type WireBatchWriteHandle = {
  kind: "batch-write-handle";
  jobs: Record<string, JobInfo>;
  handles: Record<string, WireWriteHandle>;
  /** The plan keys in request order, which decides the failure reported. */
  planOrder: string[];
};

/**
 * A package the worker loads by URL rather than by registry spec: local
 * project packages, whose models the registry does not serve. The URL must be
 * a worker-importable models entry - the dev server's transformed
 * `document-models/index.js` in dev, a prebuilt bundle under
 * `__reactor_worker__/packages/` in production.
 */
export type WorkerPackageSource = {
  /** Stable reload slot across builds of the same local project. */
  name: string;
  /** Declared package name if the slot uses an alias. */
  packageName?: string;
  version?: string;
  url: string;
};

export type VersionFingerprint = {
  appBuildId: string;
  rpcProtocolVersion: number;
  models: { id: string; version: number }[];
  // Enabled enforcement flags, sorted and joined. In the fingerprint so a
  // worker cannot keep enforcing the set it booted with after a config change.
  featureFlags?: string;
};

export type RpcHello = {
  k: "hello";
  id: CorrelationId;
  version: VersionFingerprint;
  construct?: unknown;
  packages?: string[];
  /** Connect may lend an isolated selector worker after version negotiation. */
  selectorPort?: MessagePort;
};

export type RpcRegisterPackages = {
  k: "register-packages";
  id: CorrelationId;
  specs: string[];
  /** URL-addressed packages; the worker REPLACES a source it already loaded. */
  sources?: WorkerPackageSource[];
};

export type RpcUnregisterPackages = {
  k: "unregister-packages";
  id: CorrelationId;
  names: string[];
};

// `workerGen` (present on restart-driven reloads) is the new SharedWorker name
// suffix every tab should adopt so they converge on one fresh worker.
export type RpcReload = { k: "reload"; reason: string; workerGen?: string };

// Worker lifecycle/admin channel, separate from the IReactorClient RPC surface.
export type RpcAdmin = {
  k: "admin";
  id: CorrelationId;
  method: "info" | "restart" | "clearStorage" | "migrate";
};

export type WorkerMigrationState = {
  status: "idle" | "needed" | "migrating" | "failed";
  legacyMajor?: number;
  phase?: "clone" | "dump" | "restore";
  error?: string;
};

// Owner -> tab push of the worker's migration state (initial seed on connect +
// on every change), so tabs can drive the migration banner from one flag.
export type RpcMigration = { k: "migration"; state: WorkerMigrationState };

export type WorkerInspectorInfo = {
  namespace: string;
  ownerId: string;
  bootedAtMs: number;
  connectedClients: number;
  appBuildId: string;
  rpcProtocolVersion: number;
  /** Flags this worker is enforcing, from the fingerprint that built it. */
  featureFlags?: string;
};

// Cloneable subset of renown's user (matches UserActionSigner); token minting + attribution.
export type ReactorIdentity = {
  address: string;
  chainId: number;
  networkId: string;
};

export type RpcIdentity = { k: "identity"; user: ReactorIdentity | null };

// Distributed EventBus: worker -> all tabs, fire-and-forget. `eventType` is a
// reactor IEventBus numeric type; `event` is the (cloneable) payload.
export type RpcBusEvent = { k: "bus-event"; eventType: number; event: unknown };

export type OpKind = "sync-op" | "db-op" | "inspector-op";

export type MethodCallMessage<K extends OpKind> = {
  k: K;
  id: CorrelationId;
  method: string;
  args: unknown[];
};

// syncManager commands (add/remove/triggerPull/list); the reply value is the
// reactor's RemoteMeta (its DriveCollectionId degrades to plain
// {driveId,branch} over postMessage and is rehydrated tab-side).
export type RpcSyncOp = MethodCallMessage<"sync-op">;

export type RpcDbOp = MethodCallMessage<"db-op"> & {
  /** Deadline on the owner's performance timeline, including time queued on the port. */
  expiresAtMs?: number;
};

export type RpcInspectorOp = MethodCallMessage<"inspector-op">;

/**
 * Hands the host one end of a brokered `MessageChannel` and asks it to adopt
 * the peer as a local remote. Post it with `port` in the transfer list.
 */
export type RpcAdoptSyncPeer = {
  k: "adopt-sync-peer";
  id: CorrelationId;
  peerId: string;
  channelName: string;
  /** `DriveCollectionId.key`; the class does not survive structured clone. */
  collectionIdKey: string;
  remoteName: string;
  filter: RemoteFilter;
  port: MessagePort;
};

/** Removes an adopted local peer and closes its port in the host's registry. */
export type RpcRemoveSyncPeer = {
  k: "remove-sync-peer";
  id: CorrelationId;
  peerId: string;
  channelName: string;
  remoteName: string;
};

export type RpcLiveSubscribe = {
  k: "sub-live";
  id: CorrelationId;
  sql: string;
  params: unknown[];
};

export type RpcLiveEvent = {
  k: "event-live";
  id: CorrelationId;
  results: unknown;
};

export type RpcLiveUnsub = { k: "unsub-live"; id: CorrelationId };

// Liveness heartbeat. The tab pings; the owner answers synchronously (even
// mid-build/mid-migration) so a silently-evicted worker is detectable. The pong
// echoes ownerId/bootedAtMs so a respawned (different) instance is identifiable.
export type RpcPing = {
  k: "ping";
  id: CorrelationId;
  /** Request the owner's time base before posting timed database operations. */
  databaseClock?: true;
  /** Watch the Web Lock held by this tab until it leaves. */
  watchTab?: true;
  /** Ask the worker to hold a matching lifetime lock until port disposal. */
  watchWorker?: true;
};

export type RpcPong = {
  k: "pong";
  id: CorrelationId;
  watchWorker?: true;
  /** Owner timeOrigin + now, sampled immediately before replying. */
  workerTimeMs?: number;
  ownerId: string;
  bootedAtMs: number;
};

/** A client is permanently relinquishing this transport and its subscriptions. */
export type RpcDisconnect = { k: "disconnect" };
/** A cached tab retains its heap. Pause delivery until its pageshow. */
export type RpcPageCache = { k: "suspend" | "resume" };

export type ClientMessage =
  | RpcDisconnect
  | RpcPageCache
  | RpcRequest
  | RpcAbort
  | RpcSubscribe
  | RpcUnsub
  | RpcNextPage
  | RpcHello
  | RpcRegisterPackages
  | RpcUnregisterPackages
  | RpcIdentity
  | RpcAdmin
  | RpcSyncOp
  | RpcDbOp
  | RpcInspectorOp
  | RpcAdoptSyncPeer
  | RpcRemoveSyncPeer
  | RpcLiveSubscribe
  | RpcLiveUnsub
  | RpcPing;

export type OwnerMessage =
  | RpcResponse
  | RpcError
  | RpcSubError
  | RpcLiveError
  | RpcEvent
  | RpcIndexEvent
  | { k: "worker-open"; ownerId: string }
  | { k: "selector-refused"; artifactDigest: string }
  | { k: "selector-approved"; artifactDigest: string }
  | RpcReload
  | RpcBusEvent
  | RpcLiveEvent
  | RpcMigration
  | RpcPong;

export type RpcMessage = ClientMessage | OwnerMessage;

/** Error reply kind for a client message kind, so it reaches the right registry. */
export function responseErrorKind(
  k: ClientMessage["k"],
): "err" | "sub-err" | "live-err" {
  if (k === "sub") {
    return "sub-err";
  }
  if (k === "sub-live") {
    return "live-err";
  }
  return "err";
}
