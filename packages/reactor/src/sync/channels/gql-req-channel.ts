import {
  isOlderManifest,
  isPurgeMarker,
  MARKER_REFUSAL_FEATURE,
  readPeerManifest,
  type PeerManifest,
} from "@powerhousedao/shared/document-model";
import type { ILogger } from "document-model";
import type {
  DriveCollectionId,
  IOperationIndex,
} from "../../cache/operation-index-types.js";
import type { ISyncCursorStorage } from "../../storage/interfaces.js";
import { BufferedMailbox } from "../buffered-mailbox.js";
import {
  ChannelError,
  GraphQLRequestError,
  isDriveAuthError,
  isUnidentifiedCallerError,
  isRecoverableGraphQLError,
} from "../errors.js";
import type {
  ConnectionStateChangeCallback,
  IChannel,
  PeerManifestListener,
} from "../interfaces.js";
import { type IMailbox, Mailbox } from "../mailbox.js";
import { SyncOperation } from "../sync-operation.js";
import type {
  ConnectionState,
  ConnectionStateSnapshot,
  JwtHandler,
  RemoteFilter,
  SyncEnvelope,
  SyncOperationErrorType,
  SyncRefusalHandler,
} from "../types.js";
import { ChannelErrorSource, SyncOperationStatus } from "../types.js";
import {
  consolidateSyncOperations,
  syncOperationErrorType,
  trimMailboxFromAckOrdinal,
} from "../utils.js";
import { calculateBackoffDelay } from "./interval-poll-timer.js";
import { MAX_POLLED_REFUSALS } from "../purge-refusals.js";
import type { IPollTimer } from "./poll-timer.js";
import {
  envelopesToSyncOperations,
  getLatestAppliedOrdinal,
  serializeEnvelope,
} from "./utils.js";

/**
 * Configuration parameters for GqlChannel
 */
export type GqlChannelConfig = {
  /** The GraphQL endpoint URL */
  url: string;
  /** Dynamic JWT token handler for generating fresh tokens per-request */
  jwtHandler?: JwtHandler;
  /** Told when the remote refuses a request with HTTP 401 or 403. */
  onRefused?: SyncRefusalHandler;
  /** Custom fetch function for testing (default: global fetch) */
  fetchFn?: typeof fetch;
  /** Collection to synchronize (drive-level abstraction) */
  collectionId: DriveCollectionId;
  /** Filter to apply to operations */
  filter: RemoteFilter;
  /** Base delay in ms for exponential backoff on push retries */
  retryBaseDelayMs: number;
  /** Maximum delay in ms for exponential backoff on push retries */
  retryMaxDelayMs: number;
  /** Bound on one request's fetch and body read; 0 disables it. */
  requestTimeoutMs?: number;
};

export const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

/** Agreement probe, up to three poll attempts as schema flags clear, manifest refresh. */
export const MAX_REQUESTS_PER_POLL = 5;

/**
 * Fields the auth projection added to the sync schema. A remote that predates
 * them rejects the whole query for naming one, so they are selected only while
 * the remote is known to serve them.
 */
const DECISION_FIELDS = ["deniedReason", "errorType"] as const;

/** Fields peer agreement added; a remote without them is a silent peer. */
const AGREEMENT_FIELDS = [
  "manifest",
  "manifestRevision",
  "peerManifestRevision",
  "refusals",
  "SyncRefusalInput",
] as const;

/** `kind` only on a marker refusal, sent to a peer announcing the feature. */
type RefusalWire = { documentId: string; branch: string; kind?: "marker" };

function refusalKey(refusal: RefusalWire): string {
  return `${refusal.documentId}\u0000${refusal.branch}\u0000${refusal.kind ?? ""}`;
}

/** How often a channel whose remote went silent asks again whether it serves agreement. */
const AGREEMENT_PROBE_INTERVAL_MS = 5 * 60_000;

function pushMutation(withGatedUnder: boolean): string {
  return withGatedUnder
    ? `
      mutation PushSyncEnvelopes($envelopes: [SyncEnvelopeInput!]!, $peerManifestRevision: String) {
        pushSyncEnvelopes(envelopes: $envelopes, peerManifestRevision: $peerManifestRevision)
      }
    `
    : `
      mutation PushSyncEnvelopes($envelopes: [SyncEnvelopeInput!]!) {
        pushSyncEnvelopes(envelopes: $envelopes)
      }
    `;
}

type DeadLetterWire = {
  documentId: string;
  error: string;
  errorType?: string | null;
  jobId: string;
  branch: string;
  scopes: string[];
  operationCount: number;
};

type CursorType = "inbox" | "outbox";

/** `requested`: highest ordinal no write has taken yet; `tail`: the write chain. */
type CursorWriter = {
  persisted: number;
  requested: number;
  tail: Promise<void>;
};

/** A single GraphQL request's abort signal and expiry. */
type RequestDeadline = {
  signal: AbortSignal;
  /** Resolves when the deadline passes; never resolves when unbounded. */
  expired: Promise<void>;
  timeoutMs: number;
  dispose: () => void;
};

type PollSyncEnvelopesResult = {
  pollSyncEnvelopes: {
    envelopes: SyncEnvelope[];
    ackOrdinal: number;
    deadLetters?: DeadLetterWire[];
    hasMore: boolean;
    manifestRevision?: string | null;
    peerManifestRevision?: string | null;
  };
};

/**
 * GraphQL-based synchronization channel for network communication between reactors.
 */
export class GqlRequestChannel implements IChannel {
  readonly inbox: IMailbox;
  readonly outbox: IMailbox;
  readonly deadLetter: IMailbox;
  readonly config: GqlChannelConfig;
  private readonly bufferedOutbox: BufferedMailbox;

  private readonly channelId: string;
  private readonly remoteName: string;
  private readonly cursorStorage: ISyncCursorStorage;
  private readonly operationIndex: IOperationIndex;
  private readonly pollTimer: IPollTimer;
  private readonly abortController = new AbortController();
  private isShutdown: boolean;
  private failureCount: number;
  private lastSuccessUtcMs?: number;
  private lastFailureUtcMs?: number;
  private readonly cursorWriters: Record<CursorType, CursorWriter> = {
    inbox: { persisted: 0, requested: 0, tail: Promise.resolve() },
    outbox: { persisted: 0, requested: 0, tail: Promise.resolve() },
  };
  private pushFailureCount: number = 0;
  private pushRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private pushBlocked: boolean = false;
  private isPushing: boolean = false;
  private pendingDrain: boolean = false;
  private receivingPages: boolean = false;
  /** Cleared for good the first time the remote rejects {@link DECISION_FIELDS}. */
  private peerServesDecisionFields: boolean = true;
  /** Cleared when the remote rejects {@link AGREEMENT_FIELDS}; set again by a touch that carries them. */
  private peerServesAgreement: boolean = true;
  private agreementStoppedUtcMs = 0;
  private localManifestProvider?: () => PeerManifest;
  /** Undefined until the first handshake; null for a silent peer. */
  private peerManifest: PeerManifest | null | undefined = undefined;
  private readonly peerManifestCallbacks = new Set<PeerManifestListener>();
  private manifestRefresh: Promise<void> | undefined;
  /** Polled rows this reactor could not run, reported on the next poll. */
  private readonly pendingRefusals = new Map<string, RefusalWire>();
  /** When each pushed, unacknowledged marker entry was last pushed. */
  private readonly markerPushedAt = new Map<string, number>();
  /** Documents whose marker the remote refused; its report repeats per poll. */
  private readonly refusedMarkers = new Set<string>();
  private isRecovering: boolean = false;
  private connectionState: ConnectionState = "connecting";
  /** Latest unrecoverable error was an auth rejection; cleared on connect. */
  private requiresAuth: boolean = false;
  /** Refused polls and re-registrations in a row; only a completed poll clears it. */
  private authRefusalCount: number = 0;
  /** Runs the pending re-registration attempt now; set while one is waiting. */
  private retryRecoveryNow: (() => void) | undefined;
  private recoveryRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private polling = false;
  private polledSinceStart = false;
  private readonly connectionStateCallbacks: Set<ConnectionStateChangeCallback> =
    new Set();

  constructor(
    private readonly logger: ILogger,
    channelId: string,
    remoteName: string,
    cursorStorage: ISyncCursorStorage,
    config: GqlChannelConfig,
    operationIndex: IOperationIndex,
    pollTimer: IPollTimer,
  ) {
    this.channelId = channelId;
    this.remoteName = remoteName;
    this.cursorStorage = cursorStorage;
    this.operationIndex = operationIndex;
    this.pollTimer = pollTimer;
    this.config = {
      url: config.url,
      jwtHandler: config.jwtHandler,
      onRefused: config.onRefused,
      fetchFn: config.fetchFn,
      collectionId: config.collectionId,
      filter: config.filter,
      retryBaseDelayMs: config.retryBaseDelayMs,
      retryMaxDelayMs: config.retryMaxDelayMs,
      requestTimeoutMs: config.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    };
    this.isShutdown = false;
    this.failureCount = 0;

    this.inbox = new Mailbox({ holdAckBelowMarkers: true });
    this.bufferedOutbox = new BufferedMailbox(500, 25);
    this.outbox = this.bufferedOutbox;
    this.deadLetter = new Mailbox();

    this.deadLetter.onAdded((syncOps) => {
      for (const syncOp of syncOps) {
        this.logger.warn(
          "Dead letter added for document @DocumentId on channel @ChannelId",
          syncOp.documentId,
          this.channelId,
        );
        if (syncOp.error?.source !== ChannelErrorSource.Inbox) continue;
        const errorType = syncOperationErrorType(syncOp.error);
        const refusal: RefusalWire | undefined =
          errorType === "UNSUPPORTED_PROTOCOL"
            ? { documentId: syncOp.documentId, branch: syncOp.branch }
            : errorType === "MARKER_REFUSED"
              ? {
                  documentId: syncOp.documentId,
                  branch: syncOp.branch,
                  kind: "marker",
                }
              : undefined;
        if (refusal) this.pendingRefusals.set(refusalKey(refusal), refusal);
      }
    });

    // when sync ops are added to the outbox, push them to the remote
    this.outbox.onAdded((added) => {
      if (this.isShutdown) return;
      // The buffer hands over entries removed since, e.g. a purged id's.
      const syncOps = added.filter((op) => this.outbox.get(op.id) === op);
      if (syncOps.length === 0) return;
      if (this.isPushing) {
        this.pendingDrain = true;
        return;
      }
      if (this.pushBlocked) return; // ops stay in outbox, included in next retry
      if (this.receivingPages) {
        this.pendingDrain = true;
        return;
      }
      this.attemptPush(syncOps);
    });

    // Instead of listening to syncops directly for cursor updates, we listen
    // to the mailbox. This is for efficiency: many syncops may fire on a trim,
    // but only one onRemoved callback will be fired for the batch.
    this.outbox.onRemoved((syncOps) => {
      for (const syncOp of syncOps) this.markerPushedAt.delete(syncOp.id);
      // Items for different documents apply out of order, so the highest
      // applied ordinal can pass one still in flight; a restart would skip it.
      const ordinal = Math.min(
        getLatestAppliedOrdinal(syncOps),
        this.unappliedFloor() - 1,
      );
      this.persistCursor("outbox", ordinal);
    });

    // The inbox ack, which never passes a marker still awaiting its load.
    this.inbox.onRemoved(() => {
      this.persistCursor("inbox", this.inbox.ackOrdinal);
    });
  }

  /** Advances the watermark only once the write lands; writes per row run one at a time, coalesced. */
  private persistCursor(cursorType: CursorType, ordinal: number): void {
    const writer = this.cursorWriters[cursorType];
    if (ordinal <= Math.max(writer.persisted, writer.requested)) {
      return;
    }
    writer.requested = ordinal;
    writer.tail = writer.tail.then(() => this.writeCursor(cursorType));
  }

  /** One link of a cursor write chain; never rejects, so the chain survives. */
  private async writeCursor(cursorType: CursorType): Promise<void> {
    const writer = this.cursorWriters[cursorType];
    const ordinal = writer.requested;
    if (ordinal <= writer.persisted) {
      return;
    }
    writer.requested = 0;

    try {
      await this.cursorStorage.upsert({
        remoteName: this.remoteName,
        cursorType,
        cursorOrdinal: ordinal,
        lastSyncedAtUtcMs: Date.now(),
      });
    } catch (error) {
      this.logger.error(
        "Failed to update @CursorType cursor for @ChannelId at ordinal @Ordinal; the watermark stays put so the next advance retries it: @Error",
        cursorType,
        this.channelId,
        ordinal,
        error,
      );
      return;
    }
    writer.persisted = Math.max(writer.persisted, ordinal);
  }

  /**
   * Shuts down the channel and prevents further operations.
   */
  shutdown(): Promise<void> {
    this.abortController.abort();
    this.bufferedOutbox.flush();
    this.isShutdown = true;
    this.stopPolling();

    if (this.pushRetryTimer) {
      clearTimeout(this.pushRetryTimer);
      this.pushRetryTimer = null;
    }
    this.clearRecoveryRetry();

    this.transitionConnectionState("disconnected");

    return Promise.resolve();
  }

  getConnectionState(): ConnectionStateSnapshot {
    return {
      state: this.connectionState,
      failureCount: this.failureCount,
      lastSuccessUtcMs: this.lastSuccessUtcMs ?? 0,
      lastFailureUtcMs: this.lastFailureUtcMs ?? 0,
      pushBlocked: this.pushBlocked,
      pushFailureCount: this.pushFailureCount,
      receivingPages: this.receivingPages,
      requiresAuth: this.requiresAuth,
      authRefusalCount: this.authRefusalCount,
    };
  }

  onConnectionStateChange(callback: ConnectionStateChangeCallback): () => void {
    this.connectionStateCallbacks.add(callback);
    return () => {
      this.connectionStateCallbacks.delete(callback);
    };
  }

  triggerPull(): void {
    if (this.isShutdown) return;
    this.retryPushNow();
    if (this.retryRecoveryNow) {
      this.retryRecoveryNow();
      return;
    }
    this.pollTimer.triggerNow();
  }

  /** This channel polls a remote itself; it has no holder to hear from. */
  notePoll(): void {}

  /** No holder, so nothing this channel reports may strand one. */
  lastHolderPollUtcMs(): number | undefined {
    return undefined;
  }

  setLocalManifest(provider: () => PeerManifest): void {
    this.localManifestProvider = provider;
  }

  onPeerManifest(callback: PeerManifestListener): () => void {
    this.peerManifestCallbacks.add(callback);
    return () => {
      this.peerManifestCallbacks.delete(callback);
    };
  }

  forgetMarkerRefusal(documentId: string, branch: string): void {
    this.refusedMarkers.delete(`${documentId}\u0000${branch}`);
  }

  private async hearPeer(
    manifest: PeerManifest | null,
    undelivered?: readonly SyncOperation[],
  ): Promise<void> {
    if (
      (this.peerManifest !== undefined &&
        (this.peerManifest?.revision ?? null) ===
          (manifest?.revision ?? null)) ||
      isOlderManifest(manifest, this.peerManifest)
    ) {
      return;
    }
    this.peerManifest = manifest;
    await Promise.all(
      [...this.peerManifestCallbacks].map(async (callback) => {
        try {
          await callback(manifest, undelivered);
        } catch (error) {
          this.logger.error("Peer manifest callback error: @Error", error);
        }
      }),
    );
  }

  /**
   * Re-touches once when either side's manifest moved; touching is idempotent.
   * False only when shutting down; a failed refresh raises as a recoverable
   * poll failure, so the next tick retries it.
   */
  private async refreshManifestsIfStale(
    manifestRevision: string | null | undefined,
    peerManifestRevision: string | null | undefined,
    signal: AbortSignal | undefined,
  ): Promise<boolean> {
    if (!this.peerServesAgreement || typeof manifestRevision !== "string") {
      return true;
    }
    const local = this.localManifestProvider?.().revision ?? null;
    if (
      manifestRevision === (this.peerManifest?.revision ?? null) &&
      (peerManifestRevision ?? null) === local
    ) {
      return true;
    }
    if (this.isShutdown) {
      return false;
    }
    this.manifestRefresh ??= this.touchRemoteChannel(signal)
      .then(({ ackOrdinal }) => {
        if (ackOrdinal > 0) {
          trimMailboxFromAckOrdinal(this.outbox, ackOrdinal);
        }
      })
      .finally(() => {
        this.manifestRefresh = undefined;
      });
    try {
      await this.manifestRefresh;
    } catch (error) {
      throw new Error(
        `Manifest refresh failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    return true;
  }

  /** Re-touches a silent remote in case it was upgraded. */
  private async probeAgreement(signal: AbortSignal | undefined): Promise<void> {
    this.agreementStoppedUtcMs = Date.now();
    try {
      const { ackOrdinal } = await this.touchRemoteChannel(signal);
      if (ackOrdinal > 0) {
        trimMailboxFromAckOrdinal(this.outbox, ackOrdinal);
      }
    } catch (error) {
      this.logger.error(
        "GqlChannel @ChannelId agreement probe failed: @Error",
        this.channelId,
        error,
      );
    }
  }

  /**
   * Initializes the channel by registering it on the remote server and starting polling.
   */
  async init(): Promise<void> {
    const { ackOrdinal } = await this.touchRemoteChannel(undefined);

    // get cursors -- these are the last acknowledged ordinals for the inbox and outbox
    const cursors = await this.cursorStorage.list(this.remoteName);
    const inboxOrdinal =
      cursors.find((c) => c.cursorType === "inbox")?.cursorOrdinal ?? 0;
    const outboxOrdinal =
      cursors.find((c) => c.cursorType === "outbox")?.cursorOrdinal ?? 0;
    this.inbox.init(inboxOrdinal);
    this.outbox.init(outboxOrdinal);
    this.cursorWriters.inbox.persisted = inboxOrdinal;
    this.cursorWriters.outbox.persisted = outboxOrdinal;

    if (ackOrdinal > 0) {
      trimMailboxFromAckOrdinal(this.outbox, ackOrdinal);
    }

    this.pollTimer.setDelegate((signal) => this.poll(signal));
    this.startPolling();
    this.transitionConnectionState(this.reachedState());
  }

  private startPolling(): void {
    this.polling = true;
    this.polledSinceStart = false;
    this.pollTimer.start();
    if (!this.isPushing && !this.pushBlocked) this.drainOutbox();
  }

  private stopPolling(): void {
    this.polling = false;
    this.polledSinceStart = false;
    this.receivingPages = false;
    this.pollTimer.stop();
  }

  /**
   * `"connected"` is earned by a poll completed since the loop last started; a
   * timer that polls only on demand earns it with the touch that started it.
   */
  private reachedState(): ConnectionState {
    return this.polledSinceStart || this.pollTimer.isPaused?.() === true
      ? "connected"
      : "connecting";
  }

  private transitionConnectionState(next: ConnectionState): void {
    if (next === "connected" || next === "connecting") {
      this.requiresAuth = false;
    }
    if (this.connectionState === next) return;
    this.connectionState = next;
    this.notifyConnectionState();
  }

  private notifyConnectionState(): void {
    const snapshot = this.getConnectionState();
    for (const callback of this.connectionStateCallbacks) {
      try {
        callback(snapshot);
      } catch (error) {
        this.logger.error(
          "Connection state change callback error: @Error",
          error,
        );
      }
    }
  }

  /**
   * Polls the remote for new sync envelopes; any failure of the body is recorded.
   */
  private async poll(signal: AbortSignal | undefined): Promise<void> {
    if (this.isShutdown) {
      return;
    }

    try {
      await this.pollOnce(signal);
    } catch (error) {
      if (!this.handlePollError(error)) {
        throw error;
      }
    }
  }

  private async pollOnce(signal: AbortSignal | undefined): Promise<void> {
    if (
      !this.peerServesAgreement &&
      Date.now() - this.agreementStoppedUtcMs >= AGREEMENT_PROBE_INTERVAL_MS
    ) {
      await this.probeAgreement(signal);
    }

    const response = await this.pollSyncEnvelopes(
      this.inbox.ackOrdinal,
      this.inbox.latestOrdinal,
      signal,
    );

    this.throwIfPollCancelled(signal);

    const {
      envelopes,
      ackOrdinal,
      deadLetters,
      hasMore,
      manifestRevision,
      peerManifestRevision,
    } = response;

    // first: trim outbox
    if (ackOrdinal > 0) {
      trimMailboxFromAckOrdinal(this.outbox, ackOrdinal);
    }
    this.retireRefusedMarkers(deadLetters);
    this.repushUnackedMarkers();

    // Rows are judged against the sender's record, so a stale one is refreshed
    // first. Unadmitted rows stay unacked and are served again.
    if (
      !(await this.refreshManifestsIfStale(
        manifestRevision,
        peerManifestRevision,
        signal,
      ))
    ) {
      return;
    }

    this.throwIfPollCancelled(signal);

    // convert the envelopes to sync operations
    const allSyncOps: SyncOperation[] = [];
    for (const envelope of envelopes) {
      if (envelope.type.toLowerCase() === "operations" && envelope.operations) {
        const syncOps = envelopesToSyncOperations(envelope, this.remoteName);
        for (const syncOp of syncOps) {
          syncOp.transported();
        }
        allSyncOps.push(...syncOps);
      }
    }

    // merge SyncOps sharing the same (documentId, scope, branch) so
    // multiple polled envelopes for one document become a single load job
    const consolidated =
      allSyncOps.length > 1
        ? consolidateSyncOperations(allSyncOps)
        : allSyncOps;

    if (consolidated.length > 0) {
      this.inbox.add(...consolidated);
    }

    // handle dead letters from the remote
    if (deadLetters.length > 0) {
      this.handleRemoteDeadLetters(deadLetters);
    }

    const wasReceivingPages = this.receivingPages;
    if (hasMore) {
      this.receivingPages = true;
    } else if (this.receivingPages) {
      this.receivingPages = false;
      this.drainOutbox();
    }

    const isFirstSuccess = !this.polledSinceStart;
    const wasConnected = this.connectionState === "connected";
    this.lastSuccessUtcMs = Date.now();
    this.failureCount = 0;
    this.authRefusalCount = 0;
    this.polledSinceStart = true;
    this.transitionConnectionState("connected");
    if (
      wasConnected &&
      (isFirstSuccess || wasReceivingPages !== this.receivingPages)
    ) {
      this.notifyConnectionState();
    }
  }

  /**
   * Handles dead letters reported by the remote server.
   * Creates local dead letter SyncOperations so the channel quiesces.
   */
  private handleRemoteDeadLetters(wire: DeadLetterWire[]): void {
    const deadLetters = wire.filter((dl) => {
      if (dl.errorType !== "MARKER_REFUSED") return true;
      const key = `${dl.documentId}\u0000${dl.branch}`;
      if (this.refusedMarkers.has(key)) return false;
      this.refusedMarkers.add(key);
      return true;
    });
    if (deadLetters.length === 0) return;
    for (const dl of deadLetters) {
      this.logger.error(
        "Remote dead letter on @ChannelId: document @DocumentId failed with: @Error",
        this.channelId,
        dl.documentId,
        dl.error,
      );
    }

    const syncOps: SyncOperation[] = [];
    for (const dl of deadLetters) {
      const syncOp = new SyncOperation(
        crypto.randomUUID(),
        dl.jobId,
        [],
        this.remoteName,
        dl.documentId,
        dl.scopes,
        dl.branch,
        [],
      );
      // Only the message crosses the wire, so the origin's classification is
      // carried explicitly. Without it this replica would freeze a document the
      // origin is deliberately still syncing.
      syncOp.failed(
        new ChannelError(
          ChannelErrorSource.Outbox,
          new Error(dl.error),
          (dl.errorType ?? undefined) as SyncOperationErrorType | undefined,
        ),
      );
      syncOps.push(syncOp);
    }
    this.deadLetter.add(...syncOps);
  }

  /**
   * Handles polling errors with error classification.
   * Returns true if the error was handled (caller should not rethrow).
   */
  private handlePollError(error: unknown): boolean {
    if (this.isShutdown) return true;

    const err = error instanceof Error ? error : new Error(String(error));

    if (err.message.includes("Channel not found")) {
      this.transitionConnectionState("reconnecting");
      this.recoverFromChannelNotFound();
      return true;
    }

    const classification = this.classifyError(err);

    this.failureCount++;
    this.lastFailureUtcMs = Date.now();

    const channelError = new ChannelError(ChannelErrorSource.Inbox, err);

    this.logger.error(
      "GqlChannel poll error (@FailureCount, @Classification): @Error",
      this.failureCount,
      classification,
      channelError,
    );

    if (isDriveAuthError(err)) {
      this.noteAuthRefusal();
      return false;
    }

    if (classification === "unrecoverable") {
      this.stopPolling();
      this.requiresAuth = false;
      this.transitionConnectionState("error");
      return true;
    }

    this.transitionConnectionState("error");
    return false;
  }

  /**
   * Records that the remote refused the caller. Not final: a token can expire on
   * its way out of a suspended tab, and a sign-in or a grant can follow, so the
   * caller goes on trying with backoff. Reported every time, for listeners that
   * tell a passing refusal from a lasting one.
   */
  private noteAuthRefusal(): void {
    this.requiresAuth = true;
    this.authRefusalCount++;
    if (this.connectionState === "error") {
      this.notifyConnectionState();
    } else {
      this.transitionConnectionState("error");
    }
  }

  private clearRecoveryRetry(): void {
    this.retryRecoveryNow = undefined;
    if (this.recoveryRetryTimer) {
      clearTimeout(this.recoveryRetryTimer);
      this.recoveryRetryTimer = null;
    }
  }

  /**
   * Recovers from a "Channel not found" error by re-registering and restarting polling.
   * Self-retries with backoff instead of restarting the poll timer on failure.
   */
  private recoverFromChannelNotFound(): void {
    if (this.isRecovering) return;
    this.isRecovering = true;

    this.logger.info(
      "GqlChannel @ChannelId not found on remote, re-registering...",
      this.channelId,
    );

    this.stopPolling();

    const attemptRecovery = (attempt: number): void => {
      this.clearRecoveryRetry();
      if (this.isShutdown) {
        this.isRecovering = false;
        return;
      }

      void this.touchRemoteChannel(undefined)
        .then(({ ackOrdinal }) => {
          this.logger.info(
            "GqlChannel @ChannelId re-registered successfully",
            this.channelId,
          );
          this.isRecovering = false;
          this.failureCount = 0;
          if (ackOrdinal > 0) {
            trimMailboxFromAckOrdinal(this.outbox, ackOrdinal);
          }
          this.startPolling();
          this.transitionConnectionState(this.reachedState());
          this.resumePushAfterRecovery();
        })
        .catch((recoveryError: unknown) => {
          if (this.isShutdown) return;
          const err =
            recoveryError instanceof Error
              ? recoveryError
              : new Error(String(recoveryError));
          const classification = this.classifyError(err);

          this.logger.error(
            "GqlChannel @ChannelId recovery attempt @Attempt failed (@Classification): @Error",
            this.channelId,
            attempt,
            classification,
            recoveryError,
          );

          this.failureCount++;
          this.lastFailureUtcMs = Date.now();

          if (isDriveAuthError(err)) {
            this.noteAuthRefusal();
          } else if (classification === "unrecoverable") {
            this.isRecovering = false;
            this.requiresAuth = false;
            this.transitionConnectionState("error");
            return;
          } else {
            this.transitionConnectionState("reconnecting");
          }

          const delay = calculateBackoffDelay(
            attempt,
            this.config.retryBaseDelayMs,
            this.config.retryMaxDelayMs,
            Math.random(),
          );
          this.retryRecoveryNow = () => attemptRecovery(1);
          this.recoveryRetryTimer = setTimeout(
            () => attemptRecovery(attempt + 1),
            delay,
          );
        });
    };

    attemptRecovery(1);
  }

  /**
   * Resumes pushing outbox items that were blocked while the channel was being
   * recreated. Called after a successful re-registration.
   */
  private resumePushAfterRecovery(): void {
    if (this.isShutdown) return;
    if (!this.pushBlocked) return;

    if (this.pushRetryTimer) {
      clearTimeout(this.pushRetryTimer);
      this.pushRetryTimer = null;
    }

    this.pushBlocked = false;
    this.pushFailureCount = 0;

    const items = this.outbox.items;
    if (items.length > 0) {
      this.attemptPush([...items]);
    }
  }

  /**
   * Queries the remote GraphQL endpoint for sync envelopes.
   */
  private async pollSyncEnvelopes(
    ackOrdinal: number,
    latestOrdinal: number,
    signal: AbortSignal | undefined,
  ): Promise<{
    envelopes: SyncEnvelope[];
    ackOrdinal: number;
    deadLetters: DeadLetterWire[];
    hasMore: boolean;
    manifestRevision?: string | null;
    peerManifestRevision?: string | null;
  }> {
    const variables = {
      channelId: this.channelId,
      outboxAck: ackOrdinal,
      outboxLatest: latestOrdinal,
    };

    // Each flag only ever clears, so this settles within three attempts.
    let response: PollSyncEnvelopesResult;
    let refusals: RefusalWire[] = [];
    for (;;) {
      const revision = this.peerServesAgreement
        ? this.localManifestProvider?.().revision
        : undefined;
      refusals = this.peerServesAgreement
        ? [...this.pendingRefusals.values()]
            .filter(
              (refusal) =>
                refusal.kind === undefined || this.peerTakesMarkerRefusals(),
            )
            .slice(0, MAX_POLLED_REFUSALS)
        : [];
      try {
        response = await this.executeGraphQL<PollSyncEnvelopesResult>(
          this.pollQuery(
            this.peerServesDecisionFields,
            this.peerServesAgreement,
          ),
          this.peerServesAgreement
            ? { ...variables, manifestRevision: revision, refusals }
            : variables,
          signal,
        );
        break;
      } catch (error) {
        if (this.rejectsAgreementFields(error)) {
          await this.stopAgreement();
          continue;
        }
        if (!this.rejectsDecisionFields(error)) {
          throw error;
        }
        this.logger.warn(
          "Remote @channelId does not serve deniedReason/errorType; polling without them. The remote is on an older schema, so it has neither to report.",
          this.channelId,
        );
        this.peerServesDecisionFields = false;
      }
    }

    // The server holds what was reported; a silent one keeps them pending.
    for (const refusal of refusals) {
      this.pendingRefusals.delete(refusalKey(refusal));
    }

    return {
      envelopes: response.pollSyncEnvelopes.envelopes,
      ackOrdinal: response.pollSyncEnvelopes.ackOrdinal,
      deadLetters: response.pollSyncEnvelopes.deadLetters ?? [],
      hasMore: response.pollSyncEnvelopes.hasMore,
      manifestRevision: response.pollSyncEnvelopes.manifestRevision,
      peerManifestRevision: response.pollSyncEnvelopes.peerManifestRevision,
    };
  }

  /** A peer before the feature would reject the field; its refusals wait. */
  private peerTakesMarkerRefusals(): boolean {
    return (
      this.peerManifest?.features[MARKER_REFUSAL_FEATURE]?.includes(1) === true
    );
  }

  private rejectsAgreementFields(error: unknown): boolean {
    return this.peerServesAgreement && this.isAgreementRejection(error);
  }

  private isAgreementRejection(error: unknown): boolean {
    if (
      !(error instanceof GraphQLRequestError) ||
      error.category !== "graphql" ||
      isRecoverableGraphQLError(error)
    ) {
      return false;
    }
    return AGREEMENT_FIELDS.some((field) => error.message.includes(field));
  }

  /** Resolves once what the silent peer cannot run is held. */
  private async stopAgreement(
    undelivered?: readonly SyncOperation[],
  ): Promise<void> {
    this.logger.warn(
      "Remote @channelId does not serve peer manifests; treating it as a silent peer.",
      this.channelId,
    );
    this.peerServesAgreement = false;
    this.agreementStoppedUtcMs = Date.now();
    await this.hearPeer(null, undelivered);
  }

  /**
   * True when the remote rejected the query for naming a field it does not
   * have. Selecting an unknown field fails validation for the whole query, so
   * an unhandled one takes the channel's polling down until the process
   * restarts rather than degrading.
   */
  private rejectsDecisionFields(error: unknown): boolean {
    if (!this.peerServesDecisionFields) {
      return false;
    }
    if (
      !(error instanceof GraphQLRequestError) ||
      error.category !== "graphql"
    ) {
      return false;
    }
    return DECISION_FIELDS.some((field) => error.message.includes(field));
  }

  /**
   * The poll query. `withDecisionFields` selects the two fields added with the
   * auth projection; a remote on the previous schema is polled without them.
   */
  private pollQuery(
    withDecisionFields: boolean,
    withAgreementFields: boolean,
  ): string {
    const deniedReason = withDecisionFields ? "deniedReason" : "";
    const errorType = withDecisionFields ? "errorType" : "";
    const revisions = withAgreementFields
      ? "manifestRevision\n          peerManifestRevision"
      : "";

    const revisionVariable = withAgreementFields
      ? ", $manifestRevision: String, $refusals: [SyncRefusalInput!]"
      : "";
    const revisionArgument = withAgreementFields
      ? ", manifestRevision: $manifestRevision, refusals: $refusals"
      : "";

    return `
      query PollSyncEnvelopes($channelId: String!, $outboxAck: Int!, $outboxLatest: Int!${revisionVariable}) {
        pollSyncEnvelopes(channelId: $channelId, outboxAck: $outboxAck, outboxLatest: $outboxLatest${revisionArgument}) {
          envelopes {
            type
            channelMeta {
              id
            }
            operations {
              operation {
                index
                timestampUtcMs
                hash
                skip
                error
                ${deniedReason}
                id
                action {
                  id
                  type
                  timestampUtcMs
                  input
                  scope
                  context {
                    signer {
                      user {
                        address
                        networkId
                        chainId
                      }
                      app {
                        name
                        key
                      }
                      signatures
                    }
                  }
                }
              }
              context {
                documentId
                documentType
                scope
                branch
                ordinal
              }
            }
            cursor {
              remoteName
              cursorOrdinal
              lastSyncedAtUtcMs
            }
            key
            dependsOn
          }
          ackOrdinal
          deadLetters {
            documentId
            error
            ${errorType}
            jobId
            branch
            scopes
            operationCount
          }
          hasMore
          ${revisions}
        }
      }
    `;
  }

  /**
   * Registers or updates this channel on the remote server via GraphQL mutation.
   * Returns the remote's ack ordinal so the client can trim its outbox.
   */
  private async touchRemoteChannel(
    signal: AbortSignal | undefined,
  ): Promise<{ ackOrdinal: number }> {
    let sinceTimestampUtcMs = "0";
    try {
      const result = await this.operationIndex.getLatestTimestampForCollection(
        this.config.collectionId.key,
      );
      if (result) {
        sinceTimestampUtcMs = result;
      }
    } catch {
      // If query fails, use default "0" (sends all operations)
    }

    const touch = (withAgreement: boolean) => {
      const manifest = withAgreement
        ? this.localManifestProvider?.()
        : undefined;
      return this.executeGraphQL<{
        touchChannel: {
          success: boolean;
          ackOrdinal: number;
          manifest?: unknown;
        };
      }>(
        `
      mutation TouchChannel($input: TouchChannelInput!) {
        touchChannel(input: $input) {
          success
          ackOrdinal
          ${withAgreement ? "manifest" : ""}
        }
      }
    `,
        {
          input: {
            id: this.channelId,
            name: this.channelId,
            collectionId: this.config.collectionId.key,
            filter: {
              documentId: this.config.filter.documentId,
              scope: this.config.filter.scope,
              branch: this.config.filter.branch,
            },
            sinceTimestampUtcMs,
            ...(manifest ? { manifest } : {}),
          },
        },
        signal,
      );
    };

    // Every touch asks for agreement, so an upgraded remote is heard again.
    let data;
    try {
      data = await touch(true);
      this.peerServesAgreement = true;
    } catch (error) {
      if (!this.isAgreementRejection(error)) {
        throw error;
      }
      await this.stopAgreement();
      data = await touch(false);
    }

    if (!data.touchChannel.success) {
      throw new GraphQLRequestError(
        "touchChannel returned success=false",
        "graphql",
      );
    }

    await this.hearPeer(
      this.peerServesAgreement
        ? readPeerManifest(data.touchChannel.manifest)
        : null,
    );

    return { ackOrdinal: data.touchChannel.ackOrdinal };
  }

  /**
   * Fire-and-forget push with retry on recoverable errors.
   * On success, clears push blocked state. On recoverable error, blocks
   * further pushes and schedules a retry. On unrecoverable error, moves
   * ops to deadLetter. A caller the remote does not know is recoverable: the
   * token expired on its way, or a sign-in follows.
   */
  private attemptPush(syncOps: SyncOperation[]): void {
    this.isPushing = true;
    this.pushSyncOperations(syncOps)
      .then(() => {
        this.isPushing = false;
        this.pushBlocked = false;
        this.pushFailureCount = 0;
        // A stopped or refused poll loop keeps its error; a push says nothing
        // about it.
        if (
          this.polling &&
          this.authRefusalCount === 0 &&
          (this.connectionState === "reconnecting" ||
            this.connectionState === "error")
        ) {
          this.transitionConnectionState(this.reachedState());
        }
        this.drainOutbox();
      })
      .catch((error) => {
        this.isPushing = false;
        this.pendingDrain = false;
        if (this.isShutdown) return;

        const err = error instanceof Error ? error : new Error(String(error));

        if (err.message.includes("Channel not found")) {
          this.pushBlocked = true; // keep ops in outbox; retried after recovery
          this.transitionConnectionState("reconnecting");
          this.recoverFromChannelNotFound();
          return;
        }

        const unidentified = isUnidentifiedCallerError(err);

        if (unidentified || this.classifyError(err) === "recoverable") {
          this.pushFailureCount++;
          this.pushBlocked = true;
          this.logger.error(
            "GqlChannel push failed (attempt @FailureCount), will retry: @Error",
            this.pushFailureCount,
            err,
          );
          if (this.polling && this.authRefusalCount === 0) {
            this.requiresAuth = unidentified;
            this.transitionConnectionState(
              unidentified ? "error" : "reconnecting",
            );
          }
          this.schedulePushRetry();
        } else {
          const channelError = new ChannelError(ChannelErrorSource.Outbox, err);
          for (const syncOp of syncOps) {
            syncOp.failed(channelError);
          }
          this.deadLetter.add(...syncOps);
          this.outbox.remove(...syncOps);
          this.requiresAuth = isDriveAuthError(err);
          this.transitionConnectionState("error");
        }
      });
  }

  /** Stops pushing a marker entry the remote refused; its wire has no op id. */
  private retireRefusedMarkers(deadLetters: DeadLetterWire[]): void {
    const refused = deadLetters.filter(
      (dl) => dl.errorType === "MARKER_REFUSED",
    );
    if (refused.length === 0) return;
    const retired = this.outbox.items.filter(
      (syncOp) =>
        this.markerPushedAt.has(syncOp.id) &&
        syncOp.status !== SyncOperationStatus.Applied &&
        refused.some(
          (dl) =>
            dl.documentId === syncOp.documentId && dl.branch === syncOp.branch,
        ),
    );
    if (retired.length === 0) return;
    for (const syncOp of retired) {
      syncOp.failed(
        new ChannelError(
          ChannelErrorSource.Outbox,
          new Error(`Remote refused the purge marker of ${syncOp.documentId}`),
          "MARKER_REFUSED",
        ),
      );
    }
    this.outbox.remove(...retired);
  }

  /** Re-pushes markers unacked for retryMaxDelayMs: a restarted remote lost them. */
  private repushUnackedMarkers(): void {
    if (this.isPushing || this.pushBlocked || this.receivingPages) return;
    const due = Date.now() - this.config.retryMaxDelayMs;
    const stale = this.outbox.items.filter((syncOp) => {
      const pushedAt = this.markerPushedAt.get(syncOp.id);
      return (
        pushedAt !== undefined &&
        pushedAt <= due &&
        syncOp.status !== SyncOperationStatus.Applied
      );
    });
    if (stale.length > 0) this.attemptPush(stale);
  }

  /**
   * Schedules a retry of all current outbox items using exponential backoff.
   */
  private schedulePushRetry(): void {
    if (this.pushRetryTimer) return;

    const delay = calculateBackoffDelay(
      this.pushFailureCount,
      this.config.retryBaseDelayMs,
      this.config.retryMaxDelayMs,
      Math.random(),
    );

    this.pushRetryTimer = setTimeout(() => this.retryPush(), delay);
  }

  private retryPush(): void {
    this.pushRetryTimer = null;

    if (this.isShutdown) return;

    const allItems = this.outbox.items;
    if (allItems.length === 0) {
      this.pushBlocked = false;
      this.pushFailureCount = 0;
      return;
    }

    this.attemptPush([...allItems]);
  }

  /** Makes a waiting push retry now, and starts its backoff over. */
  private retryPushNow(): void {
    if (!this.pushRetryTimer) return;
    clearTimeout(this.pushRetryTimer);
    this.pushFailureCount = 0;
    this.retryPush();
  }

  /**
   * Drains pending outbox items that arrived while a push was in-flight.
   * Server-side action.id dedup handles any overlap with the previous push.
   */
  private drainOutbox(): void {
    if (!this.pendingDrain) return;
    this.pendingDrain = false;
    if (this.isShutdown) return;
    const items = this.outbox.items;
    if (items.length === 0) return;
    this.attemptPush([...items]);
  }

  /**
   * Classifies an error as recoverable or unrecoverable based on its type.
   * Recoverable errors are transient and worth retrying (network, 5xx, parse).
   * Unrecoverable errors will not self-heal (auth, client errors, GraphQL rejections).
   * A poll goes on through an auth error all the same; see noteAuthRefusal. So
   * does a push whose caller the remote does not know; see attemptPush.
   */
  private classifyError(error: Error): "recoverable" | "unrecoverable" {
    if (!(error instanceof GraphQLRequestError)) {
      return "recoverable";
    }

    switch (error.category) {
      case "network":
        return "recoverable";
      case "http": {
        if (error.statusCode !== undefined && error.statusCode >= 500) {
          return "recoverable";
        }
        return "unrecoverable";
      }
      case "parse":
        return "recoverable";
      case "timeout":
        return "recoverable";
      case "graphql":
        // A remote that classified the failure as worth polling through is
        // taken at its word. Everything else stays permanent: it stops the poll
        // timer, and nothing restarts it.
        return isRecoverableGraphQLError(error)
          ? "recoverable"
          : "unrecoverable";
      case "missing-data":
        return "unrecoverable";
    }
  }

  /**
   * Pushes multiple sync operations to the remote via a single GraphQL mutation.
   * Creates one SyncEnvelope per SyncOperation with key/dependsOn for batch ordering.
   */
  private async pushSyncOperations(syncOps: SyncOperation[]): Promise<void> {
    const now = Date.now();
    for (const syncOp of syncOps) {
      syncOp.started();
      if (syncOp.operations.some((op) => isPurgeMarker(op))) {
        this.markerPushedAt.set(syncOp.id, now);
      }
    }

    // The server revision this push was gated under; a pre-feature server
    // rejects it, which is how a rollback of the server is noticed.
    const gatedUnder = this.peerServesAgreement
      ? this.peerManifest?.revision
      : undefined;
    try {
      await this.executeGraphQL<{ pushSyncEnvelopes: boolean }>(
        pushMutation(gatedUnder !== undefined),
        {
          envelopes: this.envelopesFor(syncOps),
          ...(gatedUnder !== undefined
            ? { peerManifestRevision: gatedUnder }
            : {}),
        },
        undefined,
      );
      for (const syncOp of syncOps) syncOp.pushed();
      return;
    } catch (error) {
      if (gatedUnder === undefined || !this.rejectsAgreementFields(error)) {
        throw error;
      }
    }

    // Resending the same envelopes would deliver what the silent peer cannot
    // run, so those are held first.
    await this.stopAgreement(syncOps);
    const unsent = new Set(this.outbox.items);
    const remaining = syncOps.filter((syncOp) => unsent.has(syncOp));
    if (remaining.length === 0) return;
    await this.executeGraphQL<{ pushSyncEnvelopes: boolean }>(
      pushMutation(false),
      { envelopes: this.envelopesFor(remaining) },
      undefined,
    );
    for (const syncOp of remaining) syncOp.pushed();
  }

  /** One envelope per SyncOperation, with key/dependsOn for batch ordering. */
  private envelopesFor(syncOps: SyncOperation[]): unknown[] {
    const jobIdToKeys = new Map<string, string[]>();
    const envelopes: SyncEnvelope[] = [];

    for (let i = 0; i < syncOps.length; i++) {
      const syncOp = syncOps[i];
      const key = String(i);

      if (syncOp.jobId) {
        if (!jobIdToKeys.has(syncOp.jobId)) {
          jobIdToKeys.set(syncOp.jobId, []);
        }
        jobIdToKeys.get(syncOp.jobId)!.push(key);
      }

      const dependsOn: string[] = [];
      for (const dep of syncOp.jobDependencies) {
        const depKeys = jobIdToKeys.get(dep);
        if (depKeys) {
          dependsOn.push(...depKeys);
        }
      }

      this.logger.debug(
        "[PUSH]: @Operations",
        syncOp.operations.map(
          (op) =>
            `(${op.context.documentId}, ${op.context.branch}, ${op.context.scope}, ${op.operation.index})`,
        ),
      );

      envelopes.push({
        type: "operations",
        channelMeta: { id: this.channelId },
        operations: syncOp.operations,
        key,
        dependsOn,
      });
    }

    return envelopes.map((e) => serializeEnvelope(e));
  }

  /**
   * Tells `onRefused` that the remote refused this channel's caller, with the
   * reason its door's JSON body names, if any.
   */
  private async reportRefusal(
    response: Response,
    deadline: RequestDeadline,
    operationName: string,
  ): Promise<void> {
    const onRefused = this.config.onRefused;
    if (!onRefused) return;
    let reason: string | undefined;
    try {
      const body = (await this.withDeadline(
        response.json() as Promise<unknown>,
        deadline,
        `${operationName} refusal body`,
      )) as { reason?: unknown } | null;
      if (typeof body?.reason === "string") reason = body.reason;
    } catch {
      // A refusal without a JSON body names no reason.
    }
    try {
      onRefused(this.config.url, {
        status: response.status === 401 ? 401 : 403,
        ...(reason ? { reason } : {}),
      });
    } catch (error) {
      this.logger.error("GqlChannel refusal handler failed: @Error", error);
    }
  }

  /**
   * Gets the authorization header value using jwtHandler. A failing handler
   * fails the request, recoverably: sent unsigned, it would be answered as an
   * anonymous caller's and read as a refusal of the signed-in one.
   */
  private async getAuthorizationHeader(): Promise<string | undefined> {
    if (!this.config.jwtHandler) {
      return undefined;
    }

    try {
      const token = await this.config.jwtHandler(this.config.url);
      if (token) {
        return `Bearer ${token}`;
      }
    } catch (error) {
      throw new GraphQLRequestError(
        `Could not sign the request: ${error instanceof Error ? error.message : String(error)}`,
        "network",
      );
    }
    return undefined;
  }

  /** Aborted by shutdown, tick cancellation or the deadline; `expired` bounds what ignores it. */
  private requestDeadline(
    timeoutMs: number,
    tick: AbortSignal | undefined,
  ): RequestDeadline {
    const controller = new AbortController();
    const onShutdown = () =>
      controller.abort(this.abortController.signal.reason);
    if (this.abortController.signal.aborted) {
      onShutdown();
    } else {
      this.abortController.signal.addEventListener("abort", onShutdown, {
        once: true,
      });
    }

    let expireTick = () => undefined as void;
    const onTickCancelled = () => {
      controller.abort(tick?.reason);
      expireTick();
    };
    if (tick?.aborted) {
      onTickCancelled();
    } else {
      tick?.addEventListener("abort", onTickCancelled, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<void>((resolve) => {
      expireTick = () => resolve();
      if (tick?.aborted) {
        resolve();
      }
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          controller.abort(new Error("request deadline exceeded"));
          resolve();
        }, timeoutMs);
      }
    });

    return {
      signal: controller.signal,
      expired,
      timeoutMs,
      dispose: () => {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        this.abortController.signal.removeEventListener("abort", onShutdown);
        tick?.removeEventListener("abort", onTickCancelled);
      },
    };
  }

  /** A cancelled poll must not touch mailboxes or cursors the next poll will. */
  private throwIfPollCancelled(signal: AbortSignal | undefined): void {
    if (signal?.aborted !== true) {
      return;
    }
    const reason: unknown = signal.reason;
    throw reason instanceof Error
      ? reason
      : new Error(`poll cancelled: ${String(reason)}`);
  }

  private async withDeadline<T>(
    work: Promise<T>,
    deadline: RequestDeadline,
    what: string,
  ): Promise<T> {
    const timedOut = Symbol("timed-out");
    const outcome = await Promise.race([
      work,
      deadline.expired.then(() => timedOut),
    ]);
    if (outcome === timedOut) {
      throw new GraphQLRequestError(
        `GraphQL ${what} timed out after ${deadline.timeoutMs}ms`,
        "timeout",
      );
    }
    return outcome as T;
  }

  /** Executes a GraphQL query or mutation against the remote endpoint. */
  private async executeGraphQL<T>(
    query: string,
    variables: Record<string, unknown> | undefined,
    signal: AbortSignal | undefined,
  ): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    const operationMatch = query.match(/(?:query|mutation)\s+(\w+)/);
    const operationName = operationMatch?.[1] ?? "unknown";

    const timeoutMs =
      this.config.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    const deadline = this.requestDeadline(timeoutMs, signal);

    let authHeader: string | undefined;
    try {
      authHeader = await this.withDeadline(
        this.getAuthorizationHeader(),
        deadline,
        `${operationName} authorization`,
      );
    } catch (error) {
      deadline.dispose();
      throw error;
    }
    if (authHeader) {
      headers["Authorization"] = authHeader;
    }
    const unsigned = this.config.jwtHandler !== undefined && !authHeader;

    this.logger.verbose(
      "GQL request @channelId @operation @url vars=@variables",
      this.channelId,
      operationName,
      this.config.url,
      JSON.stringify(variables),
    );

    const fetchFn = this.config.fetchFn ?? fetch;
    let response;
    try {
      response = await this.withDeadline(
        fetchFn(this.config.url, {
          method: "POST",
          headers,
          body: JSON.stringify({
            query,
            variables,
          }),
          signal: deadline.signal,
        }),
        deadline,
        `${operationName} request`,
      );
    } catch (error) {
      deadline.dispose();
      if (error instanceof GraphQLRequestError) {
        throw error;
      }
      throw new GraphQLRequestError(
        `GraphQL request failed: ${error instanceof Error ? error.message : String(error)}`,
        "network",
      );
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        await this.reportRefusal(response, deadline, operationName);
      }
      deadline.dispose();
      throw new GraphQLRequestError(
        `GraphQL request failed: ${response.status} ${response.statusText}`,
        "http",
        response.status,
        [],
        unsigned,
      );
    }

    let result;
    try {
      result = (await this.withDeadline(
        response.json(),
        deadline,
        `${operationName} response body`,
      )) as {
        data?: T;
        errors?: Array<{ message: string; extensions?: { code?: string } }>;
      };
    } catch (error) {
      if (error instanceof GraphQLRequestError) {
        throw error;
      }
      throw new GraphQLRequestError(
        `Failed to parse GraphQL response: ${error instanceof Error ? error.message : String(error)}`,
        "parse",
      );
    } finally {
      deadline.dispose();
    }

    this.logger.verbose(
      "GQL response @channelId @operation status=@status data=@data errors=@errors",
      this.channelId,
      operationName,
      response.status,
      JSON.stringify(result.data),
      result.errors ? JSON.stringify(result.errors) : "none",
    );

    if (result.errors) {
      throw new GraphQLRequestError(
        `GraphQL errors: ${JSON.stringify(result.errors, null, 2)}`,
        "graphql",
        undefined,
        result.errors.map((error) => error.extensions?.code),
        unsigned,
      );
    }

    if (!result.data) {
      throw new GraphQLRequestError(
        "GraphQL response missing data field",
        "missing-data",
      );
    }

    return result.data;
  }

  get poller(): IPollTimer {
    return this.pollTimer;
  }

  /** The lowest ordinal of an outbox item the remote has not applied. */
  private unappliedFloor(): number {
    let floor = Number.POSITIVE_INFINITY;
    for (const syncOp of this.outbox.items) {
      if (syncOp.status === SyncOperationStatus.Applied) continue;
      for (const op of syncOp.operations) {
        const ordinal = op.context.ordinal;
        if (ordinal > 0 && ordinal < floor) floor = ordinal;
      }
    }
    return floor;
  }
}
