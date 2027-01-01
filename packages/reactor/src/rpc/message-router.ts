import type {
  ClientMessage,
  CorrelationId,
  ErrorInfo,
  OwnerMessage,
} from "./protocol.js";
import { RpcCorrelator, type RpcRequestOptions } from "./rpc-correlator.js";
import type { IRpcTransport } from "./transport.js";

type OwnerKind = OwnerMessage["k"];
type RouteHandler = (message: OwnerMessage) => void;

/**
 * Owns the single transport.onMessage and dispatches each message to the one
 * consumer that owns its kind. Composes the shared RpcCorrelator (res/err) and
 * exposes request/nextId; attach/detach swap the transport for reconnect.
 */
export class MessageRouter {
  private readonly handlers = new Map<OwnerKind, RouteHandler>();
  private readonly disconnect = new Set<() => void>();
  private readonly closed = new Set<() => void>();
  private readonly correlator: RpcCorrelator;
  private transport: IRpcTransport | null = null;
  private reachable = false;
  private detachTransport: () => void = () => {};

  constructor(prefix = "r") {
    this.correlator = new RpcCorrelator(this, prefix);
    const settle: RouteHandler = (message) =>
      this.correlator.handleMessage(message);
    this.handlers.set("res", settle);
    this.handlers.set("err", settle);
  }

  attach(transport: IRpcTransport): void {
    this.detach();
    this.transport = transport;
    this.reachable = true;
    this.detachTransport = transport.onMessage((message) => {
      const msg = message as OwnerMessage;
      if (msg.k === "pong" && this.correlator.handleMessage(msg)) return;
      this.handlers.get(msg.k)?.(msg);
    });
  }

  detach(): void {
    if (!this.transport) return;
    this.detachTransport();
    this.detachTransport = () => {};
    this.setReachable(false);
    this.transport = null;
  }

  get connected(): boolean {
    return this.transport !== null && this.reachable;
  }

  /** A missed heartbeat ends outstanding reads without disabling recovery pings. */
  setReachable(
    reachable: boolean,
    reason: "closed" | "silent" = "closed",
  ): void {
    const wasReachable = this.reachable;
    this.reachable = reachable;
    if (reachable) return;
    if (wasReachable) for (const close of [...this.disconnect]) close();
    if (reason === "closed") {
      this.correlator.resetDatabaseClock();
      for (const close of [...this.closed]) close();
    }
  }

  onDisconnect(close: () => void): () => void {
    this.disconnect.add(close);
    return () => this.disconnect.delete(close);
  }

  rejectOnDisconnect(
    id: CorrelationId,
    error: ErrorInfo,
    when: "unreachable" | "closed" = "unreachable",
  ): () => void {
    const close = () => this.correlator.handleMessage({ k: "err", id, error });
    if (this.connected) {
      if (when !== "closed") return this.onDisconnect(close);
      this.closed.add(close);
      return () => this.closed.delete(close);
    }
    close();
    return () => {};
  }

  cancelRequest(id: CorrelationId, error: Error) {
    this.correlator.reject(id, error);
  }

  post(message: ClientMessage, transfer?: Transferable[]): void {
    if (!this.transport) {
      throw new Error("MessageRouter.post called before attach");
    }
    if (message.k === "suspend") this.correlator.resetDatabaseClock();
    this.transport.post(message, transfer);
  }

  /** Register the sole owner of a message kind; throws on a duplicate. */
  on<K extends OwnerKind>(
    kind: K,
    handler: (message: Extract<OwnerMessage, { k: K }>) => void,
  ): () => void {
    if (this.handlers.has(kind)) {
      throw new Error(`MessageRouter already has a handler for "${kind}"`);
    }
    const route = handler as RouteHandler;
    this.handlers.set(kind, route);
    return () => {
      if (this.handlers.get(kind) === route) {
        this.handlers.delete(kind);
      }
    };
  }

  request(
    build: (id: CorrelationId) => ClientMessage,
    options?: RpcRequestOptions,
  ): Promise<unknown> {
    return this.correlator.request(build, options);
  }

  nextId(): CorrelationId {
    return this.correlator.nextId();
  }
}
