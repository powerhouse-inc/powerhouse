import { fromErrorInfo } from "./error-info.js";
import type {
  ClientMessage,
  CorrelationId,
  OwnerMessage,
  RpcDbOp,
  RpcPong,
} from "./protocol.js";

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  timer?: ReturnType<typeof setTimeout>;
  cleanup?: () => void;
  transform?: (value: unknown) => unknown;
};

export type RpcRequestOptions = {
  /** Reject if no response arrives within this many ms; omit for no timeout. */
  timeoutMs?: number;
  /** Maps a successful response value (e.g. paged-result rehydration). */
  transform?: (value: unknown) => unknown;
  /** Runs after the post; may return a cleanup invoked when the request settles. */
  setup?: (id: CorrelationId) => (() => void) | void;
  /** Moved, not cloned, with the request message. */
  transfer?: Transferable[];
};

/** Anything that can send a client message (the router). */
export type RpcPoster = {
  post(message: ClientMessage, transfer?: Transferable[]): void;
};

/**
 * Request/response correlation shared by every RPC proxy: one pending map,
 * res/err settlement, and per-request timeout/transform/cleanup.
 */
export class RpcCorrelator {
  private counter = 0;
  private readonly pending = new Map<CorrelationId, Pending>();
  private readonly awaitingClock = new Map<
    CorrelationId,
    (offset: number) => void
  >();
  private clockRequest?: CorrelationId;
  private clock?: { ownerId: string; bootedAtMs: number; offset: number };

  constructor(
    private readonly poster: RpcPoster,
    private readonly prefix = "r",
  ) {}

  nextId(): CorrelationId {
    return `${this.prefix}${++this.counter}`;
  }

  resetDatabaseClock(
    error = new Error("Relational worker disconnected before execution."),
  ) {
    this.clock = undefined;
    this.clockRequest = undefined;
    for (const id of [...this.awaitingClock.keys()]) this.reject(id, error);
  }

  private observeClock({
    id,
    workerTimeMs,
    ownerId,
    bootedAtMs,
  }: RpcPong): boolean {
    const probe = this.clockRequest !== undefined && id === this.clockRequest;
    if (
      typeof workerTimeMs !== "number" ||
      !Number.isFinite(workerTimeMs) ||
      workerTimeMs < 0
    ) {
      if (probe)
        this.resetDatabaseClock(
          new Error(
            "Missing or invalid database worker clock. Reload the worker.",
          ),
        );
      return probe;
    }
    // The response trip can only shorten a deadline. A faster heartbeat may
    // improve the lower bound for future requests on this worker.
    const offset = workerTimeMs - performance.now();
    if (!probe) {
      if (
        this.clock?.ownerId === ownerId &&
        this.clock.bootedAtMs === bootedAtMs
      )
        this.clock.offset = Math.max(this.clock.offset, offset);
      return false;
    }
    this.clock = { ownerId, bootedAtMs, offset };
    this.clockRequest = undefined;
    for (const [key, send] of [...this.awaitingClock]) {
      if (!this.awaitingClock.delete(key)) continue;
      try {
        send(offset);
      } catch (error) {
        this.reject(key, error);
      }
    }
    return true;
  }

  private postDatabase(
    message: RpcDbOp,
    deadline: number,
    transfer?: Transferable[],
  ) {
    if (this.clock) {
      this.poster.post(
        { ...message, expiresAtMs: deadline + this.clock.offset },
        transfer,
      );
      return;
    }
    // Preserve postMessage snapshot and transfer semantics while the first
    // batch waits for a single clock sample from this transport.
    const copy = structuredClone({ message, transfer }, { transfer });
    this.awaitingClock.set(message.id, (offset) => {
      if (performance.now() >= deadline)
        throw new Error("Relational request expired before execution.");
      this.poster.post(
        { ...copy.message, expiresAtMs: deadline + offset },
        copy.transfer,
      );
    });
    if (this.clockRequest) return;
    this.clockRequest = this.nextId();
    this.poster.post({ k: "ping", id: this.clockRequest, databaseClock: true });
  }

  /** Returns true for replies to internal clock probes, which aren't heartbeats. */
  handleMessage(message: OwnerMessage): boolean {
    if (message.k === "pong") return this.observeClock(message);
    if (message.k !== "res" && message.k !== "err") {
      return false;
    }
    this.settle(message.id, (entry) => {
      if (message.k === "err") {
        entry.reject(fromErrorInfo(message.error));
      } else {
        entry.resolve(
          entry.transform ? entry.transform(message.value) : message.value,
        );
      }
    });
    return false;
  }

  reject(id: CorrelationId, error: unknown) {
    this.settle(id, (entry) => entry.reject(error));
  }

  private settle(id: CorrelationId, finish: (entry: Pending) => void) {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    if (this.awaitingClock.delete(id) && this.awaitingClock.size === 0)
      this.clockRequest = undefined;
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    try {
      entry.cleanup?.();
      finish(entry);
    } catch (error) {
      entry.reject(error);
    }
  }

  /** Send a request, resolving on its res/err. `build` stamps the generated id. */
  request(
    build: (id: CorrelationId) => ClientMessage,
    options: RpcRequestOptions = {},
  ): Promise<unknown> {
    const id = this.nextId();
    const message = build(id);
    const method = (message as { method?: unknown }).method;
    const label =
      typeof method === "string" ? `${message.k} "${method}"` : message.k;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const entry: Pending = { resolve, reject, transform: options.transform };
    this.pending.set(id, entry);
    const { timeoutMs } = options;
    if (timeoutMs !== undefined) {
      entry.timer = setTimeout(() => {
        this.reject(
          id,
          new Error(
            message.k === "db-op"
              ? `Reactor worker did not respond to ${label} within ${timeoutMs}ms. A statement already running may have completed. Check the result before retrying.`
              : `Reactor worker did not respond to ${label} within ${timeoutMs}ms; the worker may have failed to load`,
          ),
        );
      }, timeoutMs);
    }
    try {
      if (message.k === "db-op" && timeoutMs !== undefined) {
        if (message.id !== id)
          throw new Error(
            "Database request must use the supplied correlation ID.",
          );
        this.postDatabase(
          message,
          performance.now() + timeoutMs,
          options.transfer,
        );
      } else {
        this.poster.post(message, options.transfer);
      }
      const cleanup = options.setup?.(id);
      if (cleanup) {
        if (this.pending.has(id)) entry.cleanup = cleanup;
        else cleanup();
      }
    } catch (error) {
      this.reject(id, error);
    }
    return promise;
  }
}
