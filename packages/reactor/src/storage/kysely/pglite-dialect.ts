import type {
  DatabaseConnection,
  DatabaseIntrospector,
  Dialect,
  DialectAdapter,
  Driver,
  Kysely,
  QueryCompiler,
  QueryExecutorProvider,
  QueryResult,
  TransactionSettings,
} from "kysely";
import { CompiledQuery } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { TIMED_OUT, withDeadline } from "../../shared/utils.js";
import {
  hasTransactionControl,
  liveQueryTemplate,
} from "./pglite-transaction-control.js";

/** Structural so importing this module does not pull in the PGlite wasm bundle. */
export type PGliteSession = {
  readonly closed?: boolean;
  readonly waitReady?: Promise<void>;
  query: (
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: unknown[]; affectedRows?: number }>;
  /** Simple-query execution, used for the commit guard and session recovery. */
  exec: (sql: string) => Promise<unknown>;
  isInTransaction: () => boolean;
  execProtocol?: (
    message: Uint8Array,
    options: { syncToFs: boolean },
  ) => Promise<{ messages: readonly { name: string }[] }>;
  _runExclusiveQuery?: <T>(run: () => Promise<T>) => Promise<T>;
  /** Runs one statement once the session admits it; the dialect's deadlines start inside. */
  admit?: <T>(run: () => Promise<T>) => Promise<T>;
};

export type HardenedPGliteDialectOptions = {
  /** Opt-in bound on waiting for the single PGlite lease; 0 (the default) waits indefinitely. */
  acquireTimeoutMs: number;
  /** Bound on a call that never settles (a dead wasm call); a long synchronous statement still finishes. 0 disables it. */
  statementTimeoutMs: number;
  /** The bound for {@link isLongRunningStatement} statements, whose runtime scales with the data. */
  longStatementTimeoutMs: number;
  /** Bound on each session recovery statement, which runs against the session that just failed. */
  recoveryTimeoutMs: number;
  /** Where unrecoverable session faults and swallowed rollbacks are reported. */
  onDiagnostic: (message: string, error?: unknown) => void;
  /** Called once, the first time the session is refused as unrecoverable; the owner should restart. */
  onPoisoned: (cause: Error) => void;
};

export const DEFAULT_STATEMENT_TIMEOUT_MS = 120_000;

export const DEFAULT_LONG_STATEMENT_TIMEOUT_MS = 900_000;

export const DEFAULT_RECOVERY_TIMEOUT_MS = 15_000;

const LONG_STATEMENT_PREFIXES = [
  "vacuum",
  "analyze",
  "reindex",
  "cluster",
  "checkpoint",
  "copy",
  "alter ",
  "create ",
  "drop ",
  "truncate",
  "refresh ",
];

/** Maintenance and DDL, matched on the leading keyword of the compiled SQL. */
export function isLongRunningStatement(statement: string): boolean {
  const normalized = statement.trimStart().toLowerCase();
  return LONG_STATEMENT_PREFIXES.some((prefix) =>
    normalized.startsWith(prefix),
  );
}

function summarize(statement: string): string {
  const collapsed = statement.replace(/\s+/g, " ").trim();
  return collapsed.length > 160 ? `${collapsed.slice(0, 160)}...` : collapsed;
}

/** COMMIT in an aborted transaction silently rolls back; the guard raises first. */
const COMMIT_WITH_GUARD = "select 1 as __commit_guard; commit";

const PROBE = "select 1 as __session_probe";

const ABORTED_TRANSACTION_CODE = "25P02";

type IntrospectedDatabase = Parameters<Dialect["createIntrospector"]>[0];

export class PGliteSessionError extends Error {
  constructor(
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = "PGliteSessionError";
  }
}

export class PGliteAcquireTimeoutError extends PGliteSessionError {
  constructor(timeoutMs: number) {
    super(
      `Timed out after ${timeoutMs}ms waiting for the PGlite connection. The single session is held by a statement that never completed: a transaction awaiting a nested query on the base handle, or an abandoned stream iterator.`,
    );
    this.name = "PGliteAcquireTimeoutError";
  }
}

/** The call cannot be aborted, so it is abandoned and the session treated as poisoned. */
export class PGliteStatementTimeoutError extends PGliteSessionError {
  constructor(timeoutMs: number, statement: string) {
    super(
      `A PGlite statement neither resolved nor rejected within ${timeoutMs}ms, so its wasm call is presumed dead and the session poisoned: ${summarize(statement)}`,
    );
    this.name = "PGliteStatementTimeoutError";
  }
}

export class PGliteAbortedTransactionError extends PGliteSessionError {
  constructor(cause: unknown) {
    super(
      `Refusing to report a commit for an aborted transaction: COMMIT would have been answered with a ROLLBACK tag and nothing written. Underlying error: ${errorOf(cause).message}`,
      cause,
    );
    this.name = "PGliteAbortedTransactionError";
  }
}

/** No statement can clear the session (e.g. a stuck active portal). */
export class PGliteSessionPoisonedError extends PGliteSessionError {
  constructor(cause: unknown) {
    super(
      `The PGlite session is unrecoverable and cannot be reused; the component owning it must be restarted. Original error: ${errorOf(cause).message}`,
      cause,
    );
    this.name = "PGliteSessionPoisonedError";
  }
}

function errorOf(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** The part of the driver a connection needs to run and record bounded statements. */
type StatementGuard = {
  /** Bumped each time a hung statement is escalated. */
  readonly generation: number;
  owns(client: object): client is PGliteSession;
  assertResponsive(): void;
  runStatement<T>(
    statement: string,
    execute: () => Promise<T>,
    description?: string,
  ): Promise<T>;
  recordFailure(
    connection: HardenedPGliteConnection,
    generation: number,
    error: unknown,
  ): void;
};

function isAbortedTransactionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === ABORTED_TRANSACTION_CODE) {
    return true;
  }
  return errorOf(error).message.includes("current transaction is aborted");
}

/** `kysely-pglite-dialect` hardened for one shared session that a fault must not brick. */
export class HardenedPGliteDialect implements Dialect {
  private readonly inner: PGliteDialect;
  private readonly options: HardenedPGliteDialectOptions;

  constructor(
    private readonly client: PGliteSession,
    options: Partial<HardenedPGliteDialectOptions> = {},
  ) {
    this.inner = new PGliteDialect(client as never);
    this.options = {
      acquireTimeoutMs: options.acquireTimeoutMs ?? 0,
      statementTimeoutMs:
        options.statementTimeoutMs ?? DEFAULT_STATEMENT_TIMEOUT_MS,
      longStatementTimeoutMs:
        options.longStatementTimeoutMs ?? DEFAULT_LONG_STATEMENT_TIMEOUT_MS,
      recoveryTimeoutMs:
        options.recoveryTimeoutMs ?? DEFAULT_RECOVERY_TIMEOUT_MS,
      onDiagnostic:
        options.onDiagnostic ??
        ((message, error) => {
          console.error(`[pglite-dialect] ${message}`, error);
        }),
      onPoisoned: options.onPoisoned ?? (() => undefined),
    };
  }

  createAdapter(): DialectAdapter {
    return this.inner.createAdapter();
  }

  createDriver(): Driver {
    return new HardenedPGliteDriver(
      this.inner.createDriver(),
      this.client,
      this.options,
    );
  }

  createQueryCompiler(): QueryCompiler {
    return this.inner.createQueryCompiler();
  }

  createIntrospector(db: IntrospectedDatabase): DatabaseIntrospector {
    return this.inner.createIntrospector(db);
  }
}

// A protocol Sync asks PostgreSQL for ReadyForQuery without executing SQL or
// pulling the WASM runtime into the dialect. START TRANSACTION has no BEGIN tag.
const syncMessage = Uint8Array.of(83, 0, 0, 0, 4);
async function sessionIdle(client: PGliteSession): Promise<boolean> {
  assertOpen(client);
  if (client.isInTransaction()) return false;
  if (!client.execProtocol) return true;
  const check = async () => {
    assertOpen(client);
    const response = await client.execProtocol?.(syncMessage, {
      syncToFs: false,
    });
    const ready = response?.messages.findLast(
      (message) => message.name === "readyForQuery",
    );
    return ready !== undefined && "status" in ready && ready.status === "I";
  };
  return client._runExclusiveQuery ? client._runExclusiveQuery(check) : check();
}

type QuerySession = { query: PGliteSession["query"] };

/** Build a format() template from the original query before PGlite substitutes literal dollar signs. */
export async function getPGliteLiveQueryTemplate(
  tx: QuerySession,
  sql: string,
): Promise<string> {
  const standard = !sql.includes("\\'") || (await standardStrings(tx));
  return liveQueryTemplate(sql, standard);
}

async function standardStrings(client: QuerySession): Promise<boolean> {
  const { rows } = await client.query("show standard_conforming_strings");
  const first = rows[0];
  if (
    first &&
    typeof first === "object" &&
    "standard_conforming_strings" in first
  ) {
    if (first.standard_conforming_strings === "on") return true;
    if (first.standard_conforming_strings === "off") return false;
  }
  throw new PGliteSessionError(
    "Could not determine the PGlite string literal syntax.",
  );
}

function assertStatement(text: string, batch = false, standard = true) {
  if (hasTransactionControl(text, batch, standard))
    throw new PGliteSessionError(
      "Use db.transaction() or db.startTransaction() for transaction control.",
    );
}

class HardenedPGliteConnection implements DatabaseConnection {
  released = false;
  private nativeFailed = false;

  assertLeased() {
    if (this.released)
      throw new PGliteSessionError("The connection has been released.");
    if (this.nativeFailed)
      throw new PGliteSessionError(
        "Release this connection after a failed native PGlite operation.",
      );
  }
  failure: Error | undefined = undefined;
  rollbackFailure: Error | undefined = undefined;
  transactionOpen = false;

  constructor(
    readonly inner: DatabaseConnection,
    private readonly guard: StatementGuard,
  ) {}

  /** Never retried: a replay could commit alone a write meant for another consumer's transaction. */
  async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
    this.assertLeased();
    assertStatement(compiledQuery.sql);
    return this.run(compiledQuery.sql, () =>
      this.inner.executeQuery<R>(compiledQuery),
    );
  }

  private assertNativeLease(client: object): asserts client is PGliteSession {
    this.assertLeased();
    if (!this.guard.owns(client))
      throw new PGliteSessionError(
        "Use the database that owns this PGlite client.",
      );
    if (this.transactionOpen)
      throw new PGliteSessionError(
        "Native PGlite operations require a separate lease outside a Kysely transaction.",
      );
  }

  async requireIdle(client: PGliteSession) {
    this.assertNativeLease(client);
    // A pre-existing transaction belongs to somebody else. Never mark this
    // lease suspect or run recovery on release, even if the check fails.
    if (
      !client.execProtocol ||
      !(await this.guard.runStatement("PGlite idle check", async () => {
        // The raw protocol does not wait for WASM initialization as query() does.
        await client.waitReady;
        return sessionIdle(client);
      }))
    )
      throw new PGliteSessionError(
        "Offline migration requires a dedicated, idle PGlite client. Finish any transaction before retrying.",
      );
  }

  async native<T>(
    client: object,
    operation: PGliteNativeOperation,
    execute: (assertActive: () => void) => Promise<T>,
  ): Promise<T> {
    this.assertNativeLease(client);
    const statement = "sql" in operation ? operation.sql : operation.kind;
    const checkMode = operation.kind === "exec" && statement.includes("\\'");
    if ("sql" in operation && !checkMode)
      assertStatement(statement, operation.kind === "exec");
    return this.run(
      statement,
      async () => {
        try {
          if (checkMode) {
            assertStatement(statement, true, await standardStrings(client));
            this.guard.assertResponsive();
          }
          const result = await execute(() => this.guard.assertResponsive());
          this.guard.assertResponsive();
          // exec takes batches and extensions can start transactions internally.
          // Inspect the actual session while we still own its only lease.
          if (!(await sessionIdle(client))) {
            throw new PGliteSessionError(
              "Native PGlite operation left a transaction open. Use the transaction API for transaction control.",
            );
          }
          return result;
        } catch (error) {
          // A pinned db.connection() may catch the error before Kysely releases it.
          this.nativeFailed = true;
          throw error;
        }
      },
      "native " + operation.kind,
    );
  }

  private async run<T>(
    statement: string,
    execute: () => Promise<T>,
    description?: string,
  ): Promise<T> {
    const generation = this.guard.generation;
    try {
      return await this.guard.runStatement(statement, execute, description);
    } catch (error) {
      this.guard.recordFailure(this, generation, error);
      throw error;
    }
  }

  streamQuery<R>(
    compiledQuery: CompiledQuery,
    chunkSize?: number,
  ): AsyncIterableIterator<QueryResult<R>> {
    this.assertLeased();
    assertStatement(compiledQuery.sql);
    const inner = this.inner.streamQuery<R>(compiledQuery, chunkSize);
    return this.deadlinedStream(compiledQuery, inner);
  }

  /** Upstream issues the whole query on the first pull, so each pull is bounded like a statement. */
  private async *deadlinedStream<R>(
    compiledQuery: CompiledQuery,
    inner: AsyncIterableIterator<QueryResult<R>>,
  ): AsyncIterableIterator<QueryResult<R>> {
    for (;;) {
      this.assertLeased();
      const generation = this.guard.generation;
      let next: IteratorResult<QueryResult<R>>;
      try {
        next = await this.guard.runStatement(compiledQuery.sql, () =>
          inner.next(),
        );
      } catch (error) {
        this.guard.recordFailure(this, generation, error);
        throw error;
      }
      if (next.done === true) {
        return;
      }
      yield next.value;
    }
  }

  get suspect(): boolean {
    return (
      this.failure !== undefined ||
      this.rollbackFailure !== undefined ||
      this.transactionOpen
    );
  }
}

// A driver's lease queue covers one session, including open transactions
// between statements. A second queue would run inside the first one's BEGIN.
type SessionOwner = {
  fault: () => Error | undefined;
  onRelease?: () => void;
};
const owners = new WeakMap<PGliteSession, SessionOwner>();
const retired = new WeakSet<PGliteSession>();
const closing = new WeakSet<object>();

/** Called by a PGlite extension's close hook before draining its active lease. */
export function markPGliteSessionClosing(client: {
  readonly closed: boolean;
  close(): Promise<void>;
}): void {
  closing.add(client);
}

function accepting(session: PGliteSession): boolean {
  return !closing.has(session) && !session.closed && !retired.has(session);
}

function assertAccepting(session: PGliteSession) {
  assertOpen(session);
  if (closing.has(session))
    throw new PGliteSessionError("The PGlite client is closing.");
}

function assertOpen(session: PGliteSession) {
  if (session.closed === true || retired.has(session))
    throw new PGliteSessionError(
      "The PGlite client is closed. Open a new client before creating its database.",
    );
}

function claimSession(
  session: PGliteSession,
  fault: SessionOwner["fault"],
): () => void {
  assertAccepting(session);
  const current = owners.get(session);
  if (current) {
    const cause = current.fault();
    if (cause) throw new PGliteSessionPoisonedError(cause);
    throw new PGliteSessionError(
      "Use one Kysely instance per PGlite client. Share the reactor database, including for raw SQL via queryThroughDialect. Drain users and await db.destroy() before replacing it. With group commit the store owns the client until close.",
    );
  }
  const owner: SessionOwner = { fault };
  owners.set(session, owner);
  return () => {
    if (owners.get(session) !== owner || fault()) return;
    owners.delete(session);
    owner.onRelease?.();
  };
}

/** Reserve the underlying session before deferring sync, even before Kysely's lazy init. */
export function reserveGroupCommitSession(
  raw: PGliteSession,
  wrapper: PGliteSession,
  fault: SessionOwner["fault"],
) {
  const release = claimSession(
    raw,
    () => fault() ?? owners.get(wrapper)?.fault(),
  );
  return {
    release() {
      const driver = owners.get(wrapper);
      if (driver) driver.onRelease = release;
      else release();
    },
    retire() {
      retired.add(raw);
      retired.add(wrapper);
    },
  };
}

class HardenedPGliteDriver implements Driver, StatementGuard {
  private releaseSession?: () => void;
  private leases = 0;
  private closed = false;
  /** Set when release could not reset the session; each acquire retries the reset. */
  private sessionFault: Error | undefined = undefined;
  /** Lets an abandoned call's late settlement be told apart from current failures. */
  private statementGeneration = 0;
  /** A call abandoned at its deadline; PGlite would queue every later call behind it, so none is issued. */
  private deadCall: Error | undefined = undefined;
  private poisonReported = false;

  constructor(
    private readonly inner: Driver,
    private readonly client: PGliteSession,
    private readonly options: HardenedPGliteDialectOptions,
  ) {}

  get generation(): number {
    return this.statementGeneration;
  }

  owns(client: object): client is PGliteSession {
    return client === this.client;
  }

  assertResponsive(): void {
    if (this.deadCall !== undefined) {
      throw new PGliteSessionPoisonedError(this.deadCall);
    }
  }

  /** Bounds one statement; an expiry is escalated as a poisoned session. */
  async runStatement<T>(
    statement: string,
    execute: () => Promise<T>,
    description = statement,
  ): Promise<T> {
    this.assertResponsive();
    const timeoutMs = this.timeoutFor(statement);
    if (timeoutMs <= 0) {
      return execute();
    }

    // Escalated inside the admission, so the session is poisoned before it is released.
    return this.admitted(async () => {
      this.assertResponsive();
      const generation = this.statementGeneration;
      const outcome = await withDeadline(execute(), timeoutMs);
      if (outcome !== TIMED_OUT) {
        return outcome;
      }

      throw this.escalateHungStatement(
        new PGliteStatementTimeoutError(timeoutMs, description),
        generation,
      );
    });
  }

  /** Time spent waiting to be admitted is bounded by the session, not the deadline. */
  private admitted<T>(run: () => Promise<T>): Promise<T> {
    return this.client.admit ? this.client.admit(run) : run();
  }

  recordFailure(
    connection: HardenedPGliteConnection,
    generation: number,
    error: unknown,
  ): void {
    if (generation === this.statementGeneration) {
      connection.failure = errorOf(error);
    }
  }

  async init(): Promise<void> {
    await this.inner.init();
    this.releaseSession ??= claimSession(
      this.client,
      () => this.deadCall ?? this.sessionFault,
    );
  }

  async acquireConnection(): Promise<DatabaseConnection> {
    if (this.closed) throw new PGliteSessionError("PGlite driver closed.");
    assertAccepting(this.client);
    this.leases++;
    try {
      return await this.acquireLease();
    } catch (error) {
      this.leaseEnded();
      throw error;
    }
  }

  private async acquireLease(): Promise<DatabaseConnection> {
    const innerConnection = await this.acquireWithTimeout();
    try {
      this.assertResponsive();
      assertAccepting(this.client);
      if (this.sessionFault !== undefined) {
        const fault = this.sessionFault;
        const recovered = await this.tryRecoverSession(false);
        assertAccepting(this.client);
        if (!recovered) {
          this.reportPoisoned(fault);
          throw new PGliteSessionPoisonedError(fault);
        }
        this.sessionFault = undefined;
      }
      return new HardenedPGliteConnection(innerConnection, this);
    } catch (error) {
      await this.inner.releaseConnection(innerConnection);
      throw error;
    }
  }

  /** Kysely never rolls back after a failed BEGIN, so an aborted session is reset here. */
  async beginTransaction(
    connection: DatabaseConnection,
    settings: TransactionSettings,
  ): Promise<void> {
    const wrapper = asWrapper(connection);
    wrapper.assertLeased();
    try {
      await this.start(wrapper, settings);
      // The upstream PGlite driver only forwards isolationLevel.
      if (settings.accessMode) {
        const mode =
          settings.accessMode === "read only" ? "read only" : "read write";
        await wrapper.executeQuery(
          CompiledQuery.raw("set transaction " + mode),
        );
      }
    } catch (error) {
      // startTransaction() cannot release a connection it was never given.
      // transaction() will release it a second time in its own finally.
      await this.releaseConnection(wrapper);
      throw error;
    }
  }

  private async start(
    wrapper: HardenedPGliteConnection,
    settings: TransactionSettings,
  ) {
    const generation = this.statementGeneration;
    try {
      await this.runStatement("begin", () =>
        this.inner.beginTransaction(wrapper.inner, settings),
      );
    } catch (error) {
      this.recordFailure(wrapper, generation, error);
      if (!isAbortedTransactionError(error)) {
        throw error;
      }
      if (!(await this.tryRecoverSession(false))) {
        this.sessionFault = errorOf(error);
        throw error;
      }
      const retryGeneration = this.statementGeneration;
      try {
        await this.runStatement("begin", () =>
          this.inner.beginTransaction(wrapper.inner, settings),
        );
      } catch (retryError) {
        this.recordFailure(wrapper, retryGeneration, retryError);
        throw retryError;
      }
      wrapper.failure = undefined;
    }
    wrapper.transactionOpen = true;
  }

  async commitTransaction(connection: DatabaseConnection): Promise<void> {
    const wrapper = asWrapper(connection);
    wrapper.assertLeased();
    const generation = this.statementGeneration;
    try {
      await this.runStatement(COMMIT_WITH_GUARD, () =>
        this.client.exec(COMMIT_WITH_GUARD),
      );
    } catch (error) {
      this.recordFailure(wrapper, generation, error);
      if (isAbortedTransactionError(error)) {
        throw new PGliteAbortedTransactionError(error);
      }
      throw error;
    }
    wrapper.transactionOpen = false;
    wrapper.failure = undefined;
  }

  /** Swallowed so the original failure propagates; release resets the session. */
  async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    const wrapper = asWrapper(connection);
    wrapper.assertLeased();
    const generation = this.statementGeneration;
    try {
      await this.runStatement("rollback", () =>
        this.inner.rollbackTransaction(wrapper.inner),
      );
      wrapper.transactionOpen = false;
    } catch (error) {
      if (generation === this.statementGeneration) {
        wrapper.rollbackFailure = errorOf(error);
      }
      this.options.onDiagnostic(
        "rollback failed; preserving the original failure and recovering the session on release",
        error,
      );
    }
  }

  async releaseConnection(connection: DatabaseConnection): Promise<void> {
    const wrapper = asWrapper(connection);
    if (wrapper.released) return;
    wrapper.released = true;
    try {
      if (
        wrapper.suspect &&
        this.deadCall === undefined &&
        accepting(this.client)
      ) {
        const recovered = await this.tryRecoverSession(wrapper.transactionOpen);
        if (!recovered && accepting(this.client)) {
          this.sessionFault =
            wrapper.rollbackFailure ??
            wrapper.failure ??
            new Error("session left in a transaction");
          this.options.onDiagnostic(
            "the PGlite session could not be reset and is being marked unrecoverable",
            this.sessionFault,
          );
        }
      }
    } finally {
      await this.inner.releaseConnection(wrapper.inner);
      this.leaseEnded();
    }
  }

  private leaseEnded(): void {
    this.leases--;
    if (this.closed) this.releaseOwnership();
  }

  private releaseOwnership(): void {
    if (this.leases === 0) this.releaseSession?.();
  }

  async destroy(): Promise<void> {
    await this.inner.destroy();
    this.closed = true;
    this.releaseOwnership();
  }

  private reportPoisoned(cause: Error): void {
    if (this.poisonReported) {
      return;
    }
    this.poisonReported = true;
    try {
      this.options.onPoisoned(cause);
    } catch (error) {
      this.options.onDiagnostic("onPoisoned threw", error);
    }
  }

  private timeoutFor(statement: string): number {
    return isLongRunningStatement(statement)
      ? this.options.longStatementTimeoutMs
      : this.options.statementTimeoutMs;
  }

  /** Marks the session faulted once per generation; a stale expiry reports only itself. */
  private escalateHungStatement(
    cause: PGliteStatementTimeoutError,
    generation: number,
  ): Error {
    if (generation !== this.statementGeneration) {
      return cause;
    }

    this.statementGeneration += 1;
    this.deadCall = cause;
    this.reportPoisoned(cause);
    this.options.onDiagnostic(
      "a PGlite statement never settled within its deadline; treating the session as poisoned",
      cause,
    );
    return new PGliteSessionPoisonedError(cause);
  }

  /** A waiter that gave up still passes the lease on, so it cannot wedge the queue. */
  private async acquireWithTimeout(): Promise<DatabaseConnection> {
    const timeoutMs = this.options.acquireTimeoutMs;
    if (timeoutMs <= 0) {
      return this.inner.acquireConnection();
    }

    let abandoned = false;
    const pending = this.inner.acquireConnection().then((connection) => {
      if (!abandoned) {
        return connection;
      }
      void this.inner.releaseConnection(connection).catch(() => undefined);
      throw new PGliteAcquireTimeoutError(timeoutMs);
    });

    let handle: ReturnType<typeof setTimeout> | undefined;
    const expiry = new Promise<never>((_resolve, reject) => {
      handle = setTimeout(() => {
        abandoned = true;
        reject(new PGliteAcquireTimeoutError(timeoutMs));
      }, timeoutMs);
    });

    try {
      return await Promise.race([pending, expiry]);
    } finally {
      clearTimeout(handle);
    }
  }

  /** {@link recoverSession}, with a recovery that throws counted as failed. */
  private async tryRecoverSession(
    mustEndTransaction: boolean,
  ): Promise<boolean> {
    try {
      return await this.recoverSession(mustEndTransaction);
    } catch (error) {
      this.options.onDiagnostic("session recovery threw", error);
      return false;
    }
  }

  /** Rolls back only when told to or when the probe fails, sparing another consumer's live transaction. */
  private async recoverSession(mustEndTransaction: boolean): Promise<boolean> {
    if (this.client.closed) return false;
    if (
      !mustEndTransaction &&
      !this.client.isInTransaction() &&
      (await this.probeSession())
    ) {
      return true;
    }

    if (!(await this.recoveryExec("rollback"))) {
      this.options.onDiagnostic(
        "session rollback did not complete; the session stays suspect",
      );
    }

    if (!(await this.probeSession())) {
      return false;
    }
    return !this.client.isInTransaction();
  }

  private async probeSession(): Promise<boolean> {
    return this.recoveryExec(PROBE);
  }

  /** Kysely awaits release, so an unbounded recovery statement would hold the lease forever. */
  private async recoveryExec(statement: string): Promise<boolean> {
    if (this.deadCall !== undefined) {
      return false;
    }
    const timeoutMs = this.options.recoveryTimeoutMs;
    const run = () =>
      this.client.exec(statement).then(
        () => (statement === PROBE ? sessionIdle(this.client) : true),
        (error: unknown) => {
          this.options.onDiagnostic("recovery statement failed", error);
          return false;
        },
      );
    if (timeoutMs <= 0) {
      return run();
    }

    return this.admitted(async () => {
      if (this.deadCall !== undefined) {
        return false;
      }
      const outcome = await withDeadline(run(), timeoutMs);
      if (outcome === TIMED_OUT) {
        this.deadCall ??= new PGliteStatementTimeoutError(timeoutMs, statement);
        this.reportPoisoned(this.deadCall);
        this.options.onDiagnostic(
          `a PGlite recovery statement did not settle within ${timeoutMs}ms; the session is unrecoverable from SQL`,
        );
        return false;
      }
      return outcome;
    });
  }
}

function asWrapper(connection: DatabaseConnection): HardenedPGliteConnection {
  if (!(connection instanceof HardenedPGliteConnection)) {
    throw new PGliteSessionError(
      "Connection was not created by HardenedPGliteDialect",
    );
  }
  return connection;
}

/** Raw SQL through the dialect's queue, instead of into whatever transaction holds the session. */
export async function queryThroughDialect<DB>(
  db: Kysely<DB>,
  sql: string,
  params?: unknown[],
): Promise<unknown[]> {
  const result = await db.executeQuery<unknown>(
    CompiledQuery.raw(sql, params ?? []),
  );
  return [...result.rows];
}

/** Check under the driver's exclusive ownership, before issuing any SQL. */
export function requireIdlePGliteSession(
  db: QueryExecutorProvider,
  client: PGliteSession,
) {
  return db
    .getExecutor()
    .provideConnection((connection) =>
      asWrapper(connection).requireIdle(client),
    );
}

export type PGliteNativeOperation =
  | { readonly kind: "query" | "exec"; readonly sql: string }
  | { readonly kind: "transaction" | "listen" | "unlisten" };

/**
 * Run a trusted native call on the owning Kysely queue. Call assertActive
 * before returning from a transaction callback so a late resume rolls back.
 */
export function runPGliteOperation<T>(
  db: QueryExecutorProvider,
  client: object,
  operation: PGliteNativeOperation,
  execute: (assertActive: () => void) => Promise<T>,
): Promise<T> {
  return db
    .getExecutor()
    .provideConnection((connection) =>
      asWrapper(connection).native(client, operation, execute),
    );
}
