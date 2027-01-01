import {
  CompiledQuery,
  type Kysely,
  type Transaction,
  type TransactionSettings,
} from "kysely";
import { RPC_DEFAULT_TIMEOUT_MS } from "./op-channel.js";

// An orphan must free the session before the next caller's RPC deadline.
export const RELATIONAL_LEASE_MS = RPC_DEFAULT_TIMEOUT_MS / 2;
const expired = () => new Error("The relational transaction ended or expired.");
const rolledBack = new Error("Relational transaction rolled back.");

function remaining(expiresAtMs?: number) {
  if (expiresAtMs === undefined) return Infinity;
  const ms = expiresAtMs - (performance.timeOrigin + performance.now());
  if (!Number.isFinite(expiresAtMs) || ms <= 0)
    throw new Error("Relational request expired before execution.");
  return ms;
}

export function assertDatabaseDeadline(method: string, expiresAtMs?: number) {
  if (method !== "rollback") remaining(expiresAtMs);
}

function query(db: Kysely<unknown>, text: string, params: unknown[]) {
  return db.executeQuery(CompiledQuery.raw(text, params));
}

// The callback and its guarded COMMIT run on the same hardened Kysely as
// live queries and ordinary SQL. Do not park a ControlledTransaction across
// messages: the callback form releases the connection even when BEGIN fails.
class Lease {
  readonly ready = Promise.withResolvers<void>();
  private readonly finish = Promise.withResolvers<boolean>();
  private readonly done: Promise<void>;
  private trx?: Transaction<unknown>;
  private pending: Promise<void> = Promise.resolve();
  private ended = false;
  private cancelled = false;
  private readonly deadline: number;
  private commitBy?: number;

  private assertActive() {
    if (!this.ended && performance.now() >= this.deadline) this.cancel();
    if (this.ended) throw expired();
  }

  constructor(
    getDb: () => Promise<Kysely<unknown>>,
    settings: TransactionSettings,
    cleanup: () => void,
    expiresAtMs?: number,
  ) {
    const duration = Math.min(remaining(expiresAtMs), RELATIONAL_LEASE_MS);
    this.deadline = performance.now() + duration;
    const timer = setTimeout(() => this.cancel(), duration);
    this.done = this.run(getDb, settings).finally(() => {
      clearTimeout(timer);
      cleanup();
    });
    // Includes late failures after the port has gone away.
    void this.done.catch((error: unknown) => this.ready.reject(error));
  }

  private async run(
    getDb: () => Promise<Kysely<unknown>>,
    settings: TransactionSettings,
  ) {
    const db = await getDb();
    this.assertActive();
    let builder = db.transaction();
    if (settings.accessMode)
      builder = builder.setAccessMode(settings.accessMode);
    if (settings.isolationLevel)
      builder = builder.setIsolationLevel(settings.isolationLevel);
    await builder.execute(async (trx) => {
      this.assertActive();
      this.trx = trx;
      this.ready.resolve();
      const commit = await this.finish.promise;
      await this.pending;
      if (!commit) throw rolledBack;
      if (this.cancelled || performance.now() >= this.deadline) throw expired();
      remaining(this.commitBy);
    });
  }

  query(text: string, params: unknown[], expiresAtMs?: number) {
    this.assertActive();
    const trx = this.trx;
    if (!trx) throw expired();
    const result = this.pending.then(() => {
      if (this.cancelled || performance.now() >= this.deadline) throw expired();
      remaining(expiresAtMs);
      return query(trx, text, params);
    });
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  cancel() {
    if (this.cancelled) return;
    this.ready.reject(expired());
    this.cancelled = true;
    this.ended = true;
    this.finish.resolve(false);
  }

  async end(commit: boolean, expiresAtMs?: number) {
    // A caller can detach while its BEGIN is queued behind another tab.
    if (!commit && !this.trx) return this.cancel();
    this.assertActive();
    if (!this.trx) throw expired();
    this.ended = true;
    this.cancelled = !commit;
    this.commitBy = expiresAtMs;
    this.finish.resolve(commit);
    try {
      await this.done;
    } catch (error) {
      if (error !== rolledBack) throw error;
    }
  }
}

/** One map per connected tab. No identifier from another port is valid here. */
export class RelationalPort {
  private readonly leases = new Map<string, Lease>();
  private closed = false;
  private generation = 0;

  constructor(private readonly getDb: () => Promise<Kysely<unknown>>) {}

  // Capture before the host awaits its own startup. A suspend/resume in
  // that gap must not admit a request sent by the old page lifetime.
  request(expiresAtMs?: number) {
    const generation = this.generation;
    return (method: string, args: unknown[]) =>
      this.call(method, args, generation, expiresAtMs);
  }

  private async call(
    method: string,
    args: unknown[],
    generation: number,
    expiresAtMs?: number,
  ): Promise<unknown> {
    this.assertOpen(generation);
    assertDatabaseDeadline(method, expiresAtMs);
    if (method === "query") {
      const [text, params, id, format] = args;
      if (typeof text !== "string" || !Array.isArray(params))
        throw new Error("Invalid query");
      const result =
        id !== undefined
          ? await this.lease(id).query(text, params, expiresAtMs)
          : await this.query(text, params, generation, expiresAtMs);
      return format === "result" ? result : result.rows;
    }
    const [id, settings] = args;
    if (method === "begin") {
      if (typeof id !== "string" || !id || this.leases.has(id))
        throw new Error("Invalid transaction id");
      if (!settings || typeof settings !== "object")
        throw new Error("Invalid transaction settings");
      const lease = new Lease(
        this.getDb,
        settings,
        () => this.leases.delete(id),
        expiresAtMs,
      );
      this.leases.set(id, lease);
      await lease.ready.promise;
      return id;
    }
    if (method === "commit" || method === "rollback")
      return this.lease(id).end(method === "commit", expiresAtMs);
    throw new Error("Unknown db op: " + method);
  }

  private async query(
    text: string,
    params: unknown[],
    generation: number,
    expiresAtMs?: number,
  ) {
    const db = await this.getDb();
    this.assertOpen(generation);
    remaining(expiresAtMs);
    // Acquiring the sole PGlite connection can itself take longer than the
    // RPC deadline. Check inside the lease before issuing any SQL.
    return db.connection().execute((connection) => {
      this.assertOpen(generation);
      remaining(expiresAtMs);
      return query(connection, text, params);
    });
  }

  private assertOpen(generation: number) {
    if (this.closed || this.generation !== generation) throw expired();
  }

  private lease(id: unknown) {
    const lease = typeof id === "string" && this.leases.get(id);
    if (!lease) throw expired();
    return lease;
  }

  cancel() {
    this.generation++;
    for (const lease of this.leases.values()) lease.cancel();
  }

  close() {
    this.closed = true;
    this.cancel();
  }
}
