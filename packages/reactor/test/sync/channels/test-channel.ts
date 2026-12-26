import type { PeerManifest } from "@powerhousedao/shared/document-model";
import type { ISyncCursorStorage } from "../../../src/storage/interfaces.js";
import {
  envelopeToSyncOperation,
  getLatestAppliedOrdinal,
} from "../../../src/sync/channels/utils.js";
import { ChannelError } from "../../../src/sync/errors.js";
import type {
  ConnectionStateChangeCallback,
  IChannel,
} from "../../../src/sync/interfaces.js";
import { Mailbox } from "../../../src/sync/mailbox.js";
import type { SyncOperation } from "../../../src/sync/sync-operation.js";
import type {
  ConnectionStateSnapshot,
  RemoteCursor,
  SyncEnvelope,
} from "../../../src/sync/types.js";
import {
  ChannelErrorSource,
  SyncOperationStatus,
} from "../../../src/sync/types.js";
import { trimMailboxFromAckOrdinal } from "../../../src/sync/utils.js";

export type TestChannelOptions = {
  /** The channel at the other end, for the manifest handshake. */
  peer?: () => TestChannel | undefined;
  /** Neither announces nor hears manifests, as a reactor without the feature. */
  silent?: boolean;
  /** Announced instead of the sync manager's manifest. */
  announce?: () => PeerManifest | null;
  /** Keep sent entries until the peer acks them; resend to a replaced peer. */
  acked?: boolean;
};

/**
 * Test channel for bidirectional communication in tests.
 *
 * TestChannel enables direct bidirectional communication between two reactor
 * instances without network transport. Channels are wired together by passing
 * a send function that delivers envelopes to the peer's inbox.
 *
 * Unlike PollingChannel, TestChannel auto-sends on outbox add, making it
 * suitable for testing synchronization flows.
 */
export class TestChannel implements IChannel {
  readonly inbox: Mailbox;
  readonly outbox: Mailbox;
  readonly deadLetter: Mailbox;

  private readonly channelId: string;
  private readonly remoteName: string;
  private readonly cursorStorage: ISyncCursorStorage;
  private readonly send: (envelope: SyncEnvelope) => void;
  private isShutdown: boolean;
  readonly options: TestChannelOptions;
  private localManifestProvider?: () => PeerManifest;
  private readonly peerManifestCallbacks = new Set<
    (manifest: PeerManifest | null) => void
  >();
  private watchedInbox?: Mailbox;
  private persistedOutboxOrdinal = 0;

  constructor(
    channelId: string,
    remoteName: string,
    cursorStorage: ISyncCursorStorage,
    send: (envelope: SyncEnvelope) => void,
    options: TestChannelOptions = {},
  ) {
    this.options = options;
    this.channelId = channelId;
    this.remoteName = remoteName;
    this.cursorStorage = cursorStorage;
    this.send = send;
    this.isShutdown = false;

    this.inbox = new Mailbox({ holdAckBelowMarkers: true });
    this.outbox = new Mailbox({ holdAckBelowUnapplied: false });
    this.deadLetter = new Mailbox();

    this.outbox.onAdded((syncOps) => {
      for (const syncOp of syncOps) {
        this.handleOutboxAdded(syncOp);
      }
    });

    this.outbox.onRemoved((syncOps) => {
      let maxOrdinal = getLatestAppliedOrdinal(syncOps);
      if (this.options.acked) {
        maxOrdinal = Math.min(maxOrdinal, this.unackedFloor() - 1);
        if (maxOrdinal <= this.persistedOutboxOrdinal) return;
        this.persistedOutboxOrdinal = maxOrdinal;
      }
      if (maxOrdinal > 0) {
        void this.cursorStorage.upsert({
          remoteName: this.remoteName,
          cursorType: "outbox",
          cursorOrdinal: maxOrdinal,
          lastSyncedAtUtcMs: Date.now(),
        });
      }
    });
  }

  shutdown(): Promise<void> {
    this.isShutdown = true;
    return Promise.resolve();
  }

  getConnectionState(): ConnectionStateSnapshot {
    return {
      state: "connected",
      failureCount: 0,
      lastSuccessUtcMs: 0,
      lastFailureUtcMs: 0,
      pushBlocked: false,
      pushFailureCount: 0,
      receivingPages: false,
      requiresAuth: false,
      authRefusalCount: 0,
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onConnectionStateChange(callback: ConnectionStateChangeCallback): () => void {
    return () => {};
  }

  init(): Promise<void> {
    this.exchange();
    return Promise.resolve();
  }

  setLocalManifest(provider: () => PeerManifest): void {
    this.localManifestProvider = provider;
  }

  onPeerManifest(
    callback: (manifest: PeerManifest | null) => void,
  ): () => void {
    this.peerManifestCallbacks.add(callback);
    return () => {
      this.peerManifestCallbacks.delete(callback);
    };
  }

  /** Runs the handshake again, as a reconnect after an upgrade does. */
  reannounce(): void {
    this.exchange();
  }

  announced(): PeerManifest | null {
    if (this.options.silent) return null;
    if (this.options.announce) return this.options.announce();
    return this.localManifestProvider?.() ?? null;
  }

  hear(manifest: PeerManifest | null): void {
    if (this.options.silent) return;
    for (const callback of this.peerManifestCallbacks) {
      callback(manifest);
    }
  }

  private exchange(): void {
    const peer = this.options.peer?.();
    if (!peer || peer.isShutdown) return;
    this.hear(peer.announced());
    peer.hear(this.announced());
    this.watch(peer);
    peer.watch(this);
  }

  /** Trims by the peer's inbox ack; resends what a replaced peer never acked. */
  private watch(peer: TestChannel): void {
    if (!this.options.acked || this.watchedInbox === peer.inbox) return;
    const replaced = this.watchedInbox !== undefined;
    const inbox = peer.inbox;
    this.watchedInbox = inbox;
    inbox.onRemoved(() => {
      if (this.watchedInbox !== inbox || this.isShutdown) return;
      if (inbox.ackOrdinal > 0) {
        trimMailboxFromAckOrdinal(this.outbox, inbox.ackOrdinal);
      }
    });
    if (!replaced) return;
    for (const syncOp of this.outbox.items) {
      if (syncOp.status === SyncOperationStatus.Applied) continue;
      this.send({
        type: "operations",
        channelMeta: { id: this.channelId },
        operations: syncOp.operations,
      });
      syncOp.pushed();
    }
  }

  private unackedFloor(): number {
    let floor = Number.POSITIVE_INFINITY;
    for (const syncOp of this.outbox.items) {
      if (syncOp.status === SyncOperationStatus.Applied) continue;
      for (const op of syncOp.operations) {
        if (op.context.ordinal > 0) floor = Math.min(floor, op.context.ordinal);
      }
    }
    return floor;
  }

  triggerPull(): void {}

  notePoll(): void {}

  lastHolderPollUtcMs(): number | undefined {
    return undefined;
  }

  receive(envelope: SyncEnvelope): void {
    if (this.isShutdown) {
      throw new Error(
        `Channel ${this.channelId} is shutdown and cannot receive envelopes`,
      );
    }

    if (envelope.type === "operations" && envelope.operations) {
      const syncOp = envelopeToSyncOperation(envelope, this.remoteName);
      syncOp.transported();
      this.inbox.add(syncOp);
    }
  }

  async updateCursor(cursorOrdinal: number): Promise<void> {
    const cursor: RemoteCursor = {
      remoteName: this.remoteName,
      cursorType: "inbox",
      cursorOrdinal,
      lastSyncedAtUtcMs: Date.now(),
    };

    await this.cursorStorage.upsert(cursor);
  }

  private handleOutboxAdded(syncOp: SyncOperation): void {
    if (this.isShutdown) {
      return;
    }

    try {
      syncOp.started();

      const envelope: SyncEnvelope = {
        type: "operations",
        channelMeta: { id: this.channelId },
        operations: syncOp.operations,
      };

      this.send(envelope);
      syncOp.pushed();

      if (this.options.acked) {
        syncOp.transported();
        return;
      }
      syncOp.executed();
      this.outbox.remove(syncOp);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      const channelError = new ChannelError(ChannelErrorSource.Outbox, err);
      syncOp.failed(channelError);
      this.deadLetter.add(syncOp);
      this.outbox.remove(syncOp);
    }
  }
}
