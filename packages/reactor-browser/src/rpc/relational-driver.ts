import type { PGliteWithLive } from "@electric-sql/pglite/live";
import type { MessageRouter } from "@powerhousedao/reactor/rpc";
import type {
  CompiledQuery,
  DatabaseConnection,
  Dialect,
  Driver,
  QueryResult,
  TransactionSettings,
} from "kysely";
import {
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";
import { opChannel, RPC_DEFAULT_TIMEOUT_MS } from "./op-channel.js";

const routers = new WeakMap<object, MessageRouter>();

export function registerRelationalProxy(
  pg: PGliteWithLive,
  router: MessageRouter,
) {
  routers.set(pg, router);
  return pg;
}

// A lease belongs to one Kysely connection, never to the whole tab. Another
// query on the base handle therefore waits on the worker's ordinary queue.
class RpcConnection implements DatabaseConnection {
  private id?: string;
  private opening?: string;
  private closed = false;
  private cleanup?: () => void;
  constructor(private readonly router: MessageRouter) {}

  private call(method: string, args: unknown[]) {
    if (this.closed) throw new Error("The relational transaction has ended.");
    return opChannel(this.router, "db-op").call(method, args);
  }

  async begin(settings: TransactionSettings, active: Set<RpcConnection>) {
    if (this.closed || this.id) throw new Error("Invalid transaction state.");
    if (!this.router.connected)
      throw new Error("Relational worker disconnected.");
    this.id = crypto.randomUUID();
    active.add(this);
    const disconnect = this.router.onDisconnect(this.abort);
    if (typeof window !== "undefined")
      window.addEventListener("pagehide", this.abort);
    const timer = setTimeout(this.abort, RPC_DEFAULT_TIMEOUT_MS);
    this.cleanup = () => {
      active.delete(this);
      clearTimeout(timer);
      disconnect();
      if (typeof window !== "undefined")
        window.removeEventListener("pagehide", this.abort);
    };
    try {
      const id = await this.router.request(
        (requestId) => {
          this.opening = requestId;
          return {
            k: "db-op",
            id: requestId,
            method: "begin",
            args: [this.id, settings],
          };
        },
        { timeoutMs: RPC_DEFAULT_TIMEOUT_MS },
      );
      if (typeof id !== "string" || id !== this.id)
        throw new Error("The worker did not grant this transaction.");
    } catch (error) {
      this.abort();
      throw error;
    } finally {
      this.opening = undefined;
    }
  }

  readonly abort = () => {
    if (!this.id || this.closed) return;
    const id = this.id;
    this.id = undefined;
    this.closed = true;
    this.cleanup?.();
    this.cleanup = undefined;
    // A first BEGIN can still be waiting for the database clock. Drop it
    // before posting the rollback for a potentially admitted lease.
    if (this.opening !== undefined)
      this.router.cancelRequest(
        this.opening,
        new Error(
          "Relational transaction cancelled before BEGIN was acknowledged. The worker disconnected or the connection closed.",
        ),
      );
    try {
      this.router.post({
        k: "db-op",
        id: this.router.nextId(),
        method: "rollback",
        args: [id],
      });
    } catch {
      // The worker's lease deadline also rolls back a vanished client.
    }
  };

  release() {
    this.abort();
    this.closed = true;
  }

  async end(commit: boolean) {
    // Kysely requests rollback after a failed commit. The worker has already
    // settled the transaction, and no unleased work may use a failed handle.
    if (!commit && this.closed) return;
    if (!this.id) throw new Error("No active relational transaction.");
    try {
      await this.call(commit ? "commit" : "rollback", [this.id]);
      this.id = undefined;
    } catch (error) {
      this.abort();
      throw error;
    } finally {
      this.cleanup?.();
      this.cleanup = undefined;
    }
  }

  async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    const result = await this.call("query", [
      query.sql,
      [...query.parameters],
      this.id,
      "result",
    ]);
    // The query-only onDbOp adapter returns just the rows.
    if (Array.isArray(result)) return { rows: result as R[] };
    if (
      !result ||
      typeof result !== "object" ||
      !("rows" in result) ||
      !Array.isArray(result.rows)
    )
      throw new Error("Invalid relational query response.");
    return result as QueryResult<R>;
  }

  async *streamQuery<R>(query: CompiledQuery, size?: number) {
    if (!size || !Number.isInteger(size) || size <= 0)
      throw new Error("chunkSize must be a positive integer");
    const { rows } = await this.executeQuery<R>(query);
    for (let i = 0; i < rows.length; i += size)
      yield { rows: rows.slice(i, i + size) };
  }
}

function createDriver(router: MessageRouter): Driver {
  const active = new Set<RpcConnection>();
  const connection = (value: DatabaseConnection) => {
    if (!(value instanceof RpcConnection))
      throw new Error("Invalid relational connection");
    return value;
  };
  return {
    init: () => Promise.resolve(),
    acquireConnection: () => Promise.resolve(new RpcConnection(router)),
    beginTransaction: (c, settings) => connection(c).begin(settings, active),
    commitTransaction: (c) => connection(c).end(true),
    rollbackTransaction: (c) => connection(c).end(false),
    releaseConnection: (c) => {
      connection(c).release();
      return Promise.resolve();
    },
    destroy: () => {
      for (const c of active) c.abort();
      return Promise.resolve();
    },
  };
}
export function relationalProxyDialect(pg: unknown): Dialect | undefined {
  if (!pg || typeof pg !== "object") return;
  const router = routers.get(pg);
  if (!router) return;
  return {
    createDriver: () => createDriver(router),
    createAdapter: () => new PostgresAdapter(),
    createIntrospector: (db) => new PostgresIntrospector(db),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  };
}
