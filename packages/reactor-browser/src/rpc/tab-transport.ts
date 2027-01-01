import type {
  CorrelationId,
  IRpcTransport,
  RpcMessage,
} from "@powerhousedao/reactor/rpc";

// Posting to a browser-cached page can evict it without another pagehide.
// Hold only one-shot index invalidations. Reopen SQL watches from their
// queries on pageshow. Never spool documents, results or rows.
export const SUSPEND_MS = 5 * 60_000;
const MAX_NOTIFICATIONS = 256;

// Web Locks disappear when the owner dies, even without a MessagePort close.
// Frozen tabs keep their lock while their heartbeat timers are paused.
async function withLifetimeLock(
  role: "tab" | "owner",
  id: CorrelationId,
  signal: AbortSignal,
  acquire: () => void | Promise<void>,
) {
  try {
    await navigator.locks.request(
      "ph-reactor:" + role + ":" + id,
      { signal },
      () => {
        if (!signal.aborted) return acquire();
      },
    );
  } catch {
    // Cancellation and restricted contexts fall back to disconnect and SQL leases.
  }
}

export function trackWorkerTab(
  channel: Pick<IRpcTransport, "post"> &
    Partial<Pick<IRpcTransport, "onMessage">>,
  onWorkerGone?: () => void,
): () => void {
  const id = crypto.randomUUID();
  const controller = new AbortController();
  const hold = Promise.withResolvers<void>();
  const stop =
    onWorkerGone &&
    channel.onMessage?.((message) => {
      if (message.k !== "pong" || message.id !== id || !message.watchWorker)
        return;
      stop?.();
      void withLifetimeLock("owner", id, controller.signal, onWorkerGone);
    });
  void withLifetimeLock("tab", id, controller.signal, () => {
    channel.post({
      k: "ping",
      id,
      watchTab: true,
      ...(stop && { watchWorker: true }),
    });
    return hold.promise;
  });
  return () => {
    stop?.();
    controller.abort();
    hold.resolve();
  };
}

export class TabTransport implements IRpcTransport {
  private timer?: ReturnType<typeof setTimeout>;
  private readonly pending = new Map<
    CorrelationId | symbol,
    Extract<
      RpcMessage,
      { k: "index-event" | "selector-refused" | "selector-approved" }
    >
  >();
  private disconnected = false;
  private lifetime?: AbortController;

  constructor(
    private readonly channel: IRpcTransport,
    private readonly dispose: () => void,
  ) {}

  get paused() {
    return this.timer !== undefined;
  }

  watchTab(id: CorrelationId, announceOwner?: () => void) {
    if (this.disconnected || this.lifetime) return;
    this.lifetime = new AbortController();
    const { signal } = this.lifetime;
    if (announceOwner)
      void withLifetimeLock("owner", id, signal, () => {
        announceOwner();
        return new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
      });
    void withLifetimeLock("tab", id, signal, () => {
      this.dispose();
      this.close();
    });
  }

  pause() {
    if (this.paused) return;
    this.timer = setTimeout(() => this.expire(), SUSPEND_MS);
  }

  private expire(
    message: Extract<RpcMessage, { k: "reload" }> = {
      k: "reload",
      reason: "expired cached worker session",
    },
  ) {
    // This port alone lost the ability to resume. Other tabs stay connected.
    try {
      this.channel.post(message);
    } finally {
      this.dispose();
      this.close();
    }
  }

  resume() {
    if (!this.paused) return false;
    clearTimeout(this.timer);
    this.timer = undefined;
    for (const message of this.pending.values()) this.channel.post(message);
    this.pending.clear();
    return true;
  }

  forget(id: CorrelationId) {
    this.pending.delete(id);
  }

  clear() {
    this.disconnected = true;
    this.lifetime?.abort();
    clearTimeout(this.timer);
    this.pending.clear();
  }

  post(message: RpcMessage, transfer?: Transferable[]) {
    if (this.disconnected) return;
    if (!this.paused) return this.channel.post(message, transfer);
    if (
      (message.k === "index-event" ||
        message.k === "selector-refused" ||
        message.k === "selector-approved") &&
      this.pending.size < MAX_NOTIFICATIONS
    ) {
      // Store decisions arrive once per digest and have no subscription to cancel.
      this.pending.set(
        message.k === "index-event" ? message.id : Symbol(),
        message,
      );
      return;
    }
    if (
      message.k === "event-live" ||
      message.k === "live-err" ||
      message.k === "pong"
    )
      return;
    this.expire(message.k === "reload" ? message : undefined);
  }

  onMessage(listener: (message: RpcMessage) => void) {
    return this.channel.onMessage(listener);
  }
  close() {
    this.channel.close();
  }
}
