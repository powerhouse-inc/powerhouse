import { TabTransport } from "./tab-transport.js";
import type { Kysely } from "kysely";
import {
  assertDatabaseDeadline,
  RelationalPort,
} from "./relational-transactions.js";
import type {
  IDocumentModelRegistry,
  IReactorClient,
} from "@powerhousedao/reactor";
import type {
  AdoptSyncPeerParams,
  RemoveSyncPeerParams,
} from "./adopt-sync-peer.js";
import {
  hostResponder,
  type IHostResponder,
  ReactorHostServer,
  SubscriptionStore,
  type ClientMessage,
  type CorrelationId,
  type RpcAdmin,
  type RpcAdoptSyncPeer,
  type RpcDbOp,
  type RpcHello,
  type RpcInspectorOp,
  type RpcLiveSubscribe,
  type RpcRemoveSyncPeer,
  type RpcSyncOp,
  type VersionFingerprint,
  type WorkerInspectorInfo,
  type WorkerMigrationState,
  type WorkerPackageSource,
  RPC_PROTOCOL_VERSION,
  createPortTransport,
  type IRpcTransport,
} from "@powerhousedao/reactor/rpc";
import type { ReactorSessionIdentity } from "./connect-reactor.js";
import { SYNC_REMOTES_CHANGED_EVENT } from "./sync-manager-proxy.js";

function isDataMessage(msg: ClientMessage): boolean {
  return (
    msg.k === "req" ||
    msg.k === "sub" ||
    msg.k === "page" ||
    msg.k === "sync-op" ||
    msg.k === "db-op" ||
    msg.k === "inspector-op" ||
    msg.k === "adopt-sync-peer" ||
    msg.k === "remove-sync-peer" ||
    msg.k === "sub-live"
  );
}

/** A rejected adopt still owns the port it moved here, so close it. */
function closeTransferredPort(msg: ClientMessage): void {
  if (msg.k === "adopt-sync-peer") msg.port.close();
  if (msg.k === "hello") msg.selectorPort?.close();
}

interface SelectorAttachment {
  pause(): void;
  resume(): void;
  close(): void;
}

export type ReactorHostOptions = {
  /** Announce the owner and require a hello as the first message on each tab port. */
  requireHello?: boolean;
  onSelectorPort?: (port: MessagePort) => SelectorAttachment;
  client?: IReactorClient;
  build?: (construct: unknown) => Promise<IReactorClient>;
  /** A compatible tab joined an existing instance, possibly still opening. */
  onJoin?: (construct: unknown) => Promise<void>;
  registerPackages?: (
    specs: string[],
    sources?: WorkerPackageSource[],
  ) => Promise<void>;
  unregisterPackages?: (names: string[]) => Promise<void>;
  /** Read after boot, when the worker's package loader is bound to the store. */
  selectorRefusals?: () => IDocumentModelRegistry["selectorRefusals"];
  selectorApprovals?: () => IDocumentModelRegistry["selectorApprovals"];
  onIdentity?: (user: ReactorSessionIdentity | null) => void;
  onSyncOp?: (method: string, args: unknown[]) => Promise<unknown>;
  /** Supply the worker's shared HardenedPGliteDialect database for all SQL, including leased transactions. */
  getRelationalDb?: () => Promise<Kysely<unknown>>;
  onDbOp?: (method: string, args: unknown[]) => Promise<unknown>;
  onInspectorOp?: (method: string, args: unknown[]) => Promise<unknown>;
  /** See `localSyncPeerHandlers`, which builds both over the reactor's registry. */
  onAdoptSyncPeer?: (
    params: AdoptSyncPeerParams,
    port: MessagePort,
  ) => Promise<void>;
  onRemoveSyncPeer?: (params: RemoveSyncPeerParams) => Promise<void>;
  onLiveQuery?: (
    sql: string,
    params: unknown[],
    onResults: (results: unknown) => void,
  ) => Promise<() => void>;
  // Worker identity + restart for the admin/inspector channel.
  namespace?: string;
  appBuildId?: string;
  ownerId?: string;
  bootedAtMs?: number;
  onAdminRestart?: () => void;
  onAdminClearStorage?: () => Promise<void>;
  onAdminMigrate?: () => Promise<void>;
  /** Stops the reactor and releases its stores once the worker is retired. */
  onRetire?: (reason: string) => Promise<void>;
  /** Bounded; a deploy's reload waits on it while data is already refused. */
  drainBeforeReload?: () => Promise<void>;
};

function versionsCompatible(
  a: VersionFingerprint,
  b: VersionFingerprint,
): boolean {
  return (
    a.appBuildId === b.appBuildId &&
    a.rpcProtocolVersion === b.rpcProtocolVersion &&
    (a.featureFlags ?? "") === (b.featureFlags ?? "")
  );
}

// Deterministic per version so every new-build tab converges on one fresh
// worker; the flags are in it so a flag-only change lands on a fresh one too.
function workerGenForVersion(version: VersionFingerprint): string {
  const flags = version.featureFlags ?? "";
  const suffix = flags === "" ? "" : `-${hashFlags(flags)}`;
  return `v${version.rpcProtocolVersion}-${version.appBuildId}${suffix}`;
}

const VERSION_MISMATCH = "reactor version mismatch";
const FLAGS_CHANGED = "reactor enforcement flags changed";

/** Whether a reload reason comes from a build fingerprint mismatch. */
export function isFingerprintMismatchReload(reason: string): boolean {
  return reason === VERSION_MISMATCH || reason.startsWith(FLAGS_CHANGED);
}

/** Names what differs, so a reload is diagnosable from the tab's console. */
function mismatchReason(
  baseline: VersionFingerprint,
  incoming: VersionFingerprint,
): string {
  if ((baseline.featureFlags ?? "") !== (incoming.featureFlags ?? "")) {
    return `${FLAGS_CHANGED} (worker: ${
      baseline.featureFlags || "none"
    }, tab: ${incoming.featureFlags || "none"})`;
  }
  return VERSION_MISMATCH;
}

// Worker names end up in devtools and IndexedDB keys, so the flag set is
// reduced to a short stable token rather than spelled out.
function hashFlags(flags: string): string {
  let hash = 0;
  for (let i = 0; i < flags.length; i++) {
    hash = (hash * 31 + flags.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

export const RETIRED_WORKER_RELOAD_REASON = "worker retired";
export const REPLACED_WORKER_RELOAD_REASON = "worker replaced";

function retiredError(): Error {
  return new Error("This worker was retired; reloading into the current one");
}

type Retirement = { reason: string; workerGen: string };

interface TabSession {
  db?: RelationalPort;
  drain(): void;
  resume(): void;
}

function maintenanceError(): Error {
  return new Error("Worker storage maintenance in progress");
}

export class ReactorHost {
  private readonly options: ReactorHostOptions;
  private readonly disposers = new Set<() => void>();
  private readonly clients = new Map<TabTransport, TabSession>();
  private clientPromise: Promise<IReactorClient> | null = null;
  // Ops after a failed build get its error until a hello rebuilds.
  private buildFailure: { error: unknown } | null = null;
  private baseline: VersionFingerprint | null = null;
  private readonly ownerId: string;
  private readonly bootedAtMs: number;
  private migrationState: WorkerMigrationState | null = null;
  private retirement: Retirement | null = null;
  private maintenance?: { reload?: Retirement };
  private reloadSent = false;

  constructor(options: ReactorHostOptions) {
    this.options = options;
    this.ownerId = options.ownerId ?? crypto.randomUUID();
    this.bootedAtMs = options.bootedAtMs ?? Date.now();
    if (options.client) {
      this.clientPromise = Promise.resolve(options.client);
    }
  }

  connect(channel: IRpcTransport): () => void {
    const transport = new TabTransport(channel, () => dispose());
    const watches = new Map<CorrelationId, RpcLiveSubscribe>();
    let server: ReactorHostServer | null = null;
    let ready = false;
    let disconnected = false;
    let needsHello = this.options.requireHello === true;
    let selectors: SelectorAttachment | undefined;
    let stopRefusals: (() => void) | undefined;
    let stopApprovals: (() => void) | undefined;
    const attachSelectors = (port: MessagePort) => {
      if (
        selectors ||
        disconnected ||
        this.retired ||
        !this.options.onSelectorPort
      ) {
        port.close();
        return;
      }
      selectors = this.options.onSelectorPort(port);
    };
    const buffer: ClientMessage[] = [];
    const liveSubs = new SubscriptionStore();
    const reply = hostResponder(transport);
    const db =
      this.options.getRelationalDb &&
      new RelationalPort(this.options.getRelationalDb);
    const session: TabSession = {
      db,
      drain() {
        db?.cancel();
        liveSubs.drain();
      },
      resume: () => {
        if (
          disconnected ||
          transport.paused ||
          this.maintenance ||
          this.retired
        )
          return;
        for (const watch of watches.values()) {
          if (!liveSubs.get(watch.id))
            void this.handleLiveSubscribe(watch, transport, reply, liveSubs);
        }
      },
    };

    const ensureServer = async (construct?: unknown): Promise<boolean> => {
      const client = await this.resolveClient(construct);
      if (disconnected) return false;
      if (server) return true;
      server = new ReactorHostServer(client, transport);
      stopRefusals = this.options
        .selectorRefusals?.()
        ?.subscribe((artifactDigest) => {
          transport.post({ k: "selector-refused", artifactDigest });
        });
      stopApprovals = this.options
        .selectorApprovals?.()
        ?.subscribe((artifactDigest) => {
          transport.post({ k: "selector-approved", artifactDigest });
        });
      return true;
    };

    // Start the hello's imports before this tab's later package changes. Don't
    // wait for imports to finish: a replacement or removal can cancel one.
    let opening: Promise<boolean> | undefined;
    const openForHello = (construct?: unknown) => {
      opening = ensureServer(construct);
      return opening;
    };

    // Drain only after init (server + package registration) completes, in order.
    // Messages arriving mid-drain stay buffered (ready flips last) so order holds.
    const drainBuffer = async (): Promise<void> => {
      while (buffer.length > 0) {
        const message = buffer.shift()!;
        if ((this.maintenance || this.retired) && isDataMessage(message)) {
          reply.errForKind(
            message,
            this.retired ? retiredError() : maintenanceError(),
          );
          continue;
        }
        await server!.handleMessage(message);
      }
      ready = true;
    };

    const detach = transport.onMessage((message) => {
      const msg = message as ClientMessage;
      // WebKit can attach an existing tab port to a fresh SharedWorker. The
      // previous owner's queued messages cannot initialize this one.
      if (needsHello && msg.k !== "disconnect") {
        if (msg.k !== "hello") {
          closeTransferredPort(msg);
          transport.post({
            k: "reload",
            reason: REPLACED_WORKER_RELOAD_REASON,
          });
          if (msg.k !== "ping")
            reply.errForKind(msg, new Error(REPLACED_WORKER_RELOAD_REASON));
          dispose();
          transport.close();
          return;
        }
        needsHello = false;
      }
      if (msg.k === "ping" && msg.watchTab)
        transport.watchTab(
          msg.id,
          msg.watchWorker
            ? () =>
                transport.post({
                  k: "pong",
                  id: msg.id,
                  watchWorker: true,
                  ownerId: this.ownerId,
                  bootedAtMs: this.bootedAtMs,
                })
            : undefined,
        );
      if (msg.k === "disconnect") {
        dispose();
        transport.close();
        return;
      }
      if (msg.k === "suspend") {
        transport.pause();
        selectors?.pause();
        session.drain();
        return;
      }
      if (msg.k === "resume") {
        if (transport.resume() && !this.retired) {
          selectors?.resume();
          session.resume();
        }
        return;
      }
      if (msg.k === "unsub-live") {
        watches.delete(msg.id);
        liveSubs.end(msg.id);
        return;
      }
      if (transport.paused) {
        if (msg.k === "abort" || msg.k === "unsub") {
          if (msg.k === "unsub") transport.forget(msg.id);
          void server?.handleMessage(msg);
        }
        closeTransferredPort(msg);
        return;
      }
      if (msg.k === "ping") {
        transport.post({
          k: "pong",
          id: msg.id,
          ...(msg.databaseClock && {
            workerTimeMs: performance.timeOrigin + performance.now(),
          }),
          ownerId: this.ownerId,
          bootedAtMs: this.bootedAtMs,
        });
        return;
      }
      if (this.migrationState?.status === "migrating" && isDataMessage(msg)) {
        // Route the rejection to the kind's owner (sub -> sub-err, etc.).
        closeTransferredPort(msg);
        reply.errForKind(msg, new Error("migration in progress"));
        return;
      }
      // No reload here: a tab past its poisoned-store budget stays put on purpose.
      if (
        (this.maintenance || this.retired) &&
        (isDataMessage(msg) ||
          (this.maintenance && msg.k === "hello") ||
          msg.k === "register-packages" ||
          msg.k === "unregister-packages")
      ) {
        closeTransferredPort(msg);
        reply.errForKind(
          msg,
          this.retired ? retiredError() : maintenanceError(),
        );
        return;
      }
      if (msg.k === "hello") {
        void this.handleHello(
          msg,
          attachSelectors,
          reply,
          openForHello,
          drainBuffer,
        );
        return;
      }
      if (msg.k === "register-packages" || msg.k === "unregister-packages") {
        void reply.run(msg.id, async () => {
          await opening;
          await this.awaitClientReady();
          if (disconnected) return;
          if (msg.k === "unregister-packages")
            return this.options.unregisterPackages?.(msg.names);
          return this.options.registerPackages?.(msg.specs, msg.sources);
        });
        return;
      }
      if (msg.k === "identity") {
        // The tab's identity carries its credential beside the signer fields.
        this.options.onIdentity?.(msg.user as ReactorSessionIdentity | null);
        return;
      }
      if (msg.k === "sync-op") {
        void this.handleSyncOp(msg, reply);
        return;
      }
      if (msg.k === "db-op") {
        void this.handleOp(
          msg,
          db?.request(msg.expiresAtMs) ?? this.options.onDbOp,
          "db",
          reply,
        );
        return;
      }
      if (msg.k === "inspector-op") {
        void this.handleOp(msg, this.options.onInspectorOp, "inspector", reply);
        return;
      }
      if (msg.k === "adopt-sync-peer") {
        void this.handleAdoptSyncPeer(msg, reply);
        return;
      }
      if (msg.k === "remove-sync-peer") {
        void this.handleRemoveSyncPeer(msg, reply);
        return;
      }
      if (msg.k === "sub-live") {
        watches.set(msg.id, msg);
        void this.handleLiveSubscribe(msg, transport, reply, liveSubs);
        return;
      }
      if (msg.k === "admin") {
        this.handleAdmin(msg, reply, transport);
        return;
      }
      if (ready && server) {
        void server.handleMessage(msg);
      } else {
        buffer.push(msg);
      }
    });

    this.clients.set(transport, session);
    if (needsHello) transport.post({ k: "worker-open", ownerId: this.ownerId });
    if (this.migrationState) {
      transport.post({ k: "migration", state: this.migrationState });
    }
    // Mid-drain it waits for the broadcast, which reaches it too.
    if (this.retirement && this.reloadSent) {
      transport.post({ k: "reload", ...this.retirement });
    }
    if (this.options.client && !this.retired) {
      void ensureServer()
        .then(drainBuffer)
        .catch((error) => {
          console.error("ReactorHost buffer drain failed", error);
        });
    }

    const dispose = () => {
      if (!this.disposers.delete(dispose)) return;
      disconnected = true;
      stopRefusals?.();
      stopApprovals?.();
      selectors?.close();
      transport.clear();
      watches.clear();
      buffer.length = 0;
      db?.close();
      server?.stop();
      detach();
      liveSubs.drain();
      this.clients.delete(transport);
    };
    this.disposers.add(dispose);
    return dispose;
  }

  connectPort(port: MessagePort): () => void {
    const dispose = this.connect(createPortTransport(port));
    port.addEventListener("close", dispose, { once: true });
    return dispose;
  }

  // Fan out a reactor bus event to every connected tab, fire-and-forget.
  broadcastBusEvent(eventType: number, event: unknown): void {
    for (const transport of this.clients.keys()) {
      transport.post({ k: "bus-event", eventType, event });
    }
  }

  // Tell every connected tab to reload; `workerGen` makes them adopt one fresh worker name.
  broadcastReload(reason: string, workerGen?: string): void {
    for (const transport of this.clients.keys()) {
      transport.post({ k: "reload", reason, workerGen });
    }
  }

  // A reload this worker never recovers from; tabs that connect later get it too.
  // A deploy's reload waits for the drain: the tabs keep the worker alive.
  retireAndReload(reason: string, workerGen: string): void {
    if (this.retirement) {
      return;
    }
    // The last tab leaving can kill the worker halfway through its file work.
    // A final clear/migration result supersedes a fault reported during close.
    if (this.maintenance) {
      this.maintenance.reload = { reason, workerGen };
      return;
    }
    this.retirement = { reason, workerGen };
    for (const session of this.clients.values()) session.db?.close();
    const drain = this.options.drainBeforeReload;
    if (!drain || !isFingerprintMismatchReload(reason)) {
      this.sendReload(reason, workerGen);
      return;
    }
    void this.drainThenReload(drain, reason, workerGen);
  }

  private async drainThenReload(
    drain: () => Promise<void>,
    reason: string,
    workerGen: string,
  ): Promise<void> {
    try {
      await drain();
    } catch (error) {
      console.error("ReactorHost drain before reload failed", error);
    }
    this.sendReload(reason, workerGen);
  }

  private sendReload(reason: string, workerGen: string): void {
    this.reloadSent = true;
    this.broadcastReload(reason, workerGen);
    this.stopRetired(reason);
  }

  private stopRetired(reason: string): void {
    this.options.onRetire?.(reason).catch((error: unknown) => {
      console.error("ReactorHost retirement cleanup failed", error);
    });
  }

  // Cache + fan out the worker's migration state so tabs drive the banner from it.
  setMigrationState(state: WorkerMigrationState): void {
    this.migrationState = state;
    for (const transport of this.clients.keys()) {
      transport.post({ k: "migration", state });
    }
  }

  get retired(): boolean {
    return this.retirement !== null;
  }

  get connectionCount(): number {
    return [...this.clients.keys()].filter((client) => !client.paused).length;
  }

  private handleAdmin(
    message: RpcAdmin,
    reply: IHostResponder,
    transport: IRpcTransport,
  ): void {
    // A retired worker no longer owns the store: send the tab to the one that does.
    if (this.retirement && message.method !== "info") {
      if (this.reloadSent) {
        transport.post({
          k: "reload",
          reason: RETIRED_WORKER_RELOAD_REASON,
          workerGen: this.retirement.workerGen,
        });
      }
      reply.err(message.id, retiredError());
      return;
    }
    if (this.maintenance && message.method !== "info") {
      reply.err(message.id, maintenanceError());
      return;
    }
    if (message.method === "restart") {
      this.options.onAdminRestart?.();
      reply.ok(message.id);
      return;
    }
    if (message.method === "clearStorage") {
      void this.handleAdminAsync(
        this.options.onAdminClearStorage,
        message,
        reply,
      );
      return;
    }
    if (message.method === "migrate") {
      void this.handleAdminAsync(this.options.onAdminMigrate, message, reply);
      return;
    }
    const info: WorkerInspectorInfo = {
      namespace: this.options.namespace ?? "",
      ownerId: this.ownerId,
      bootedAtMs: this.bootedAtMs,
      connectedClients: this.connectionCount,
      appBuildId:
        this.baseline?.appBuildId ?? this.options.appBuildId ?? "unknown",
      rpcProtocolVersion:
        this.baseline?.rpcProtocolVersion ?? RPC_PROTOCOL_VERSION,
      featureFlags: this.baseline?.featureFlags ?? "",
    };
    reply.ok(message.id, info);
  }

  private async handleAdminAsync(
    handler: (() => Promise<void>) | undefined,
    message: RpcAdmin,
    reply: IHostResponder,
  ): Promise<void> {
    await reply.run(message.id, async () => {
      const operation: { reload?: Retirement } = {};
      this.maintenance = operation;
      try {
        for (const session of this.clients.values()) session.drain();
        if (this.clientPromise) await this.clientPromise;
        await handler?.();
      } finally {
        this.maintenance = undefined;
        if (operation.reload) {
          this.retireAndReload(
            operation.reload.reason,
            operation.reload.workerGen,
          );
        } else {
          for (const session of this.clients.values()) session.resume();
        }
      }
    });
  }

  private resolveClient(construct?: unknown): Promise<IReactorClient> {
    // A retired worker's client may sit on stopped stores.
    if (this.retirement) {
      return Promise.reject(retiredError());
    }
    if (!this.clientPromise) {
      const build = this.options.build;
      if (!build) {
        return Promise.reject(
          new Error("ReactorHost has no client or builder"),
        );
      }
      const pending = build(construct);
      this.clientPromise = pending;
      this.buildFailure = null;
      // A build outliving the retirement holds stores onRetire left to it.
      void pending.then(
        () => {
          // Mid-drain, the reload's own stop comes after.
          if (this.retirement && this.reloadSent) {
            this.stopRetired(this.retirement.reason);
          }
        },
        () => undefined,
      );
      pending.catch((error: unknown) => {
        if (this.clientPromise === pending) {
          this.clientPromise = null;
          this.buildFailure = { error };
        }
      });
    }
    return this.clientPromise;
  }

  private async awaitClientReady(): Promise<void> {
    if (this.clientPromise) await this.clientPromise;
    if (this.retired) throw retiredError();
    if (this.maintenance) throw maintenanceError();
    if (this.buildFailure) throw this.buildFailure.error;
  }

  private requireHandler<T>(
    handler: T | undefined,
    message: ClientMessage,
    reply: IHostResponder,
    label: string,
  ): handler is T {
    if (handler) {
      return true;
    }
    reply.errForKind(message, new Error(`ReactorHost has no ${label} handler`));
    return false;
  }

  // A mismatch retires the worker for good: every tab reloads onto one gen.
  private async handleHello(
    message: RpcHello,
    attachSelectors: (port: MessagePort) => void,
    reply: IHostResponder,
    ensureServer: (construct?: unknown) => Promise<boolean>,
    drainBuffer: () => Promise<void>,
  ): Promise<void> {
    if (this.baseline) {
      if (!versionsCompatible(this.baseline, message.version)) {
        closeTransferredPort(message);
        // Salted per instance: the bare gen can be this worker's own name.
        this.retireAndReload(
          mismatchReason(this.baseline, message.version),
          `${workerGenForVersion(message.version)}-${this.ownerId.slice(0, 8)}`,
        );
        reply.ok(message.id, { ok: false });
        return;
      }
    } else {
      this.baseline = message.version;
    }
    await reply.run(message.id, async () => {
      if (message.selectorPort) attachSelectors(message.selectorPort);
      const onJoin = this.clientPromise && this.options.onJoin;
      if (!(await ensureServer(message.construct))) return;
      const specs = message.packages;
      if (onJoin || specs?.length) {
        await this.awaitClientReady();
        await Promise.all([
          specs?.length ? this.options.registerPackages?.(specs) : undefined,
          onJoin?.(message.construct),
        ]);
      }
      // Packages are registered; replay buffered data messages in order.
      await drainBuffer();
    });
  }

  private async handleOp(
    message: RpcSyncOp | RpcDbOp | RpcInspectorOp,
    handler:
      | ((method: string, args: unknown[]) => Promise<unknown>)
      | undefined,
    label: string,
    reply: IHostResponder,
  ): Promise<void> {
    if (!this.requireHandler(handler, message, reply, label)) {
      return;
    }
    await reply.run(
      message.id,
      async () => {
        await this.awaitClientReady();
        if (message.k === "db-op")
          assertDatabaseDeadline(message.method, message.expiresAtMs);
        return handler(message.method, message.args);
      },
      (value) => value,
    );
  }

  /** An `add` or `remove` changes the remotes every tab lists. */
  private async handleSyncOp(
    message: RpcSyncOp,
    reply: IHostResponder,
  ): Promise<void> {
    const handler = this.options.onSyncOp;
    if (!this.requireHandler(handler, message, reply, "sync")) {
      return;
    }
    const changesRemotes =
      message.method === "add" || message.method === "remove";
    await reply.run(
      message.id,
      async () => {
        await this.awaitClientReady();
        const value = await handler(message.method, message.args);
        if (changesRemotes) await this.broadcastRemotes();
        return value;
      },
      (value) => value,
    );
  }

  /** Closes the moved port on every failure; the sender can no longer close it. */
  private async handleAdoptSyncPeer(
    message: RpcAdoptSyncPeer,
    reply: IHostResponder,
  ): Promise<void> {
    const handler = this.options.onAdoptSyncPeer;
    if (!handler) {
      closeTransferredPort(message);
      reply.errForKind(
        message,
        new Error("ReactorHost has no adopt-sync-peer handler"),
      );
      return;
    }
    await reply.run(message.id, async () => {
      try {
        await this.awaitClientReady();
        await handler(
          {
            peerId: message.peerId,
            channelName: message.channelName,
            collectionIdKey: message.collectionIdKey,
            remoteName: message.remoteName,
            filter: message.filter,
          },
          message.port,
        );
      } catch (error) {
        closeTransferredPort(message);
        throw error;
      }
      await this.broadcastRemotes();
    });
  }

  private async handleRemoveSyncPeer(
    message: RpcRemoveSyncPeer,
    reply: IHostResponder,
  ): Promise<void> {
    const handler = this.options.onRemoveSyncPeer;
    if (!this.requireHandler(handler, message, reply, "remove-sync-peer")) {
      return;
    }
    await reply.run(message.id, async () => {
      await this.awaitClientReady();
      await handler({
        peerId: message.peerId,
        channelName: message.channelName,
        remoteName: message.remoteName,
      });
      await this.broadcastRemotes();
    });
  }

  // Sent before the adopt/remove reply, so the sender's own tab is current when it resolves.
  private async broadcastRemotes(): Promise<void> {
    const list = this.options.onSyncOp;
    if (!list) return;
    try {
      this.broadcastBusEvent(SYNC_REMOTES_CHANGED_EVENT, {
        remotes: await list("list", []),
      });
    } catch (error) {
      console.error("ReactorHost could not list remotes for its tabs", error);
    }
  }

  private async handleLiveSubscribe(
    message: RpcLiveSubscribe,
    transport: IRpcTransport,
    reply: IHostResponder,
    liveSubs: SubscriptionStore,
  ): Promise<void> {
    const handler = this.options.onLiveQuery;
    if (!this.requireHandler(handler, message, reply, "live-query")) {
      return;
    }
    // A page can resume and replace the same watch while an earlier
    // subscribe or unsubscribe is still in flight.
    let current: () => void = () => undefined;
    liveSubs.set(message.id, current);
    try {
      await this.awaitClientReady();
      const unsubscribe = await handler(
        message.sql,
        message.params,
        (results) => {
          if (liveSubs.get(message.id) === current) {
            transport.post({ k: "event-live", id: message.id, results });
          }
        },
      );
      // unsub-live raced ahead during the await: tear down, don't leak.
      if (liveSubs.get(message.id) !== current) {
        unsubscribe();
        return;
      }
      current = unsubscribe;
      liveSubs.set(message.id, current);
    } catch (error) {
      if (liveSubs.get(message.id) !== current) return;
      liveSubs.delete(message.id);
      reply.errForKind(message, error);
    }
  }
}
