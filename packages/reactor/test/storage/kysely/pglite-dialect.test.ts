import { PGlite } from "@electric-sql/pglite";
import { Kysely, sql } from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGroupCommitStorage } from "../../../src/storage/kysely/group-commit-storage.js";
import {
  HardenedPGliteDialect,
  isLongRunningStatement,
  markPGliteSessionClosing,
  PGliteAcquireTimeoutError,
  PGliteSessionPoisonedError,
  PGliteStatementTimeoutError,
  queryThroughDialect,
  runPGliteOperation,
  type PGliteSession,
} from "../../../src/storage/kysely/pglite-dialect.js";

type Row = { id: number };
type Schema = { t: Row };

const ACQUIRE_TIMEOUT_MS = 250;

let open: Array<{ db: Kysely<Schema>; pg: PGlite }> = [];

async function freshDb(
  client?: PGliteSession,
  acquireTimeoutMs = ACQUIRE_TIMEOUT_MS,
): Promise<{ pg: PGlite; db: Kysely<Schema> }> {
  const pg = new PGlite();
  await pg.waitReady;
  const db = new Kysely<Schema>({
    dialect: new HardenedPGliteDialect(client ?? pg, {
      acquireTimeoutMs,
      onDiagnostic: () => undefined,
    }),
  });
  await sql`create table t (id int primary key)`.execute(db);
  open.push({ db, pg });
  return { pg, db };
}

afterEach(async () => {
  const toClose = open;
  open = [];
  for (const { pg } of toClose) {
    await pg.close().catch(() => undefined);
  }
});

describe("HardenedPGliteDialect", () => {
  it("refuses an independent transaction queue on the same session until its owner releases it", async () => {
    const { db, pg } = await freshDb();
    const connection = () =>
      new Kysely<Schema>({ dialect: new HardenedPGliteDialect(pg) });
    const second = connection();
    try {
      await expect(sql`select 2`.execute(second)).rejects.toThrow("one Kysely");
      expect(
        (await sql`select 1 as v`.execute(db.withSchema("public"))).rows,
      ).toEqual([{ v: 1 }]);
    } finally {
      await second.destroy();
      await db.destroy();
    }
    const fresh = connection();
    try {
      expect((await sql`select 3 as v`.execute(fresh)).rows).toEqual([
        { v: 3 },
      ]);
    } finally {
      await fresh.destroy();
    }
  });

  it("keeps a closing driver's session reserved through its last transaction", async () => {
    const { db, pg } = await freshDb();
    const next = new Kysely<Schema>({ dialect: new HardenedPGliteDialect(pg) });
    try {
      await db.transaction().execute(async (trx) => {
        await sql`insert into t values (1)`.execute(trx);
        await db.destroy();
        await expect(sql`select * from t`.execute(next)).rejects.toThrow(
          "one Kysely",
        );
      });
      expect((await sql`select * from t`.execute(next)).rows).toEqual([
        { id: 1 },
      ]);
    } finally {
      await next.destroy();
    }
  });

  it("does not touch the protocol when the session closes before the query lock is granted", async () => {
    let closed = false;
    const protocol = vi.fn(() =>
      Promise.resolve({
        messages: [{ name: "readyForQuery", status: "I" }],
      }),
    );
    const exec = vi.fn(() => Promise.resolve([]));
    const client = {
      get closed() {
        return closed;
      },
      query: () => Promise.resolve({ rows: [] }),
      exec,
      execProtocol: protocol,
      isInTransaction: () => false,
      _runExclusiveQuery: <T>(run: () => Promise<T>) => {
        closed = true;
        return run();
      },
    };
    const { db } = await freshDb(client);
    await expect(
      runPGliteOperation(db, client, { kind: "listen" }, () =>
        Promise.resolve(1),
      ),
    ).rejects.toThrow(/closed/);
    expect(protocol).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    await db.destroy();
  });

  it("still reports an admitted operation that stalls while a close hook is draining", async () => {
    const pg = new PGlite();
    await pg.waitReady;
    const onPoisoned = vi.fn();
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(pg, {
        statementTimeoutMs: 50,
        onPoisoned,
        onDiagnostic: vi.fn(),
      }),
    });
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const operation = runPGliteOperation(db, pg, { kind: "listen" }, () => {
      entered.resolve();
      return resume.promise;
    });
    try {
      await entered.promise;
      markPGliteSessionClosing(pg);
      await expect(operation).rejects.toBeInstanceOf(
        PGliteSessionPoisonedError,
      );
      expect(onPoisoned).toHaveBeenCalledExactlyOnceWith(
        expect.any(PGliteStatementTimeoutError),
      );
    } finally {
      resume.resolve();
      await db.destroy();
      await pg.close();
    }
  });

  it("refuses an unrelated native client and an existing transaction without invoking either call", async () => {
    const { pg, db } = await freshDb();
    const call = vi.fn(() => Promise.resolve(1));
    await expect(
      runPGliteOperation(db, {}, { kind: "listen" }, call),
    ).rejects.toThrow("owns this PGlite");
    await db.transaction().execute(async (trx) => {
      await expect(
        runPGliteOperation(trx, pg, { kind: "transaction" }, call),
      ).rejects.toThrow("outside a Kysely transaction");
      await sql`insert into t values (4)`.execute(trx);
    });
    expect(call).not.toHaveBeenCalled();
    expect(await db.selectFrom("t").selectAll().execute()).toEqual([{ id: 4 }]);
  });

  it.each(["", "; select 1 / 0"])(
    "isolates an extension that leaves a transaction open%s",
    async (failure) => {
      const { pg, db } = await freshDb();
      const statement =
        "select 1; /* maintenance */ begin; insert into t values (1)" + failure;
      await db.connection().execute(async (single) => {
        await expect(
          runPGliteOperation(single, pg, { kind: "transaction" }, () =>
            pg.exec(statement),
          ),
        ).rejects.toThrow(failure ? /division by zero/ : /transaction control/);
        await expect(
          sql`insert into t values (2)`.execute(single),
        ).rejects.toThrow(/native/i);
      });
      expect(pg.isInTransaction()).toBe(false);
      await sql`insert into t values (3)`.execute(db);
      expect(await db.selectFrom("t").selectAll().execute()).toEqual([
        { id: 3 },
      ]);
    },
  );

  it.each(["", "; select 1 / 0"])(
    "checks PostgreSQL's own transaction state after a native extension%s",
    async (failure) => {
      const { pg, db } = await freshDb();
      await expect(
        runPGliteOperation(db, pg, { kind: "transaction" }, () =>
          pg.exec("start transaction; insert into t values (10)" + failure),
        ),
      ).rejects.toThrow(failure ? /division by zero/ : /transaction control/);
      await sql`insert into t values (20)`.execute(db);
      await pg.exec("rollback");
      expect(await db.selectFrom("t").selectAll().execute()).toEqual([
        { id: 20 },
      ]);
    },
  );

  it("checks the session's string syntax before allowing a batch to start", async () => {
    const { pg, db } = await freshDb();
    const run = (text: string) =>
      runPGliteOperation(db, pg, { kind: "exec", sql: text }, () =>
        pg.exec(text),
      );
    await run("set standard_conforming_strings = off");
    await expect(run("select 'a\\''; start transaction")).rejects.toThrow(
      /transaction control/,
    );
    await expect(run("select 'a\\';begin' as value")).resolves.toMatchObject([
      { rows: [{ value: "a';begin" }] },
    ]);
    await run("reset standard_conforming_strings");
    await expect(run("select 'a\\'; start transaction")).rejects.toThrow(
      /transaction control/,
    );
  });

  it("handles long comment separators in ordinary batches and continued strings", async () => {
    const { pg, db } = await freshDb();
    const run = (text: string) =>
      runPGliteOperation(db, pg, { kind: "exec", sql: text }, () =>
        pg.exec(text),
      );
    const divider = "-".repeat(4096);
    for (const prefix of ["E", ""]) {
      if (!prefix) await run("set standard_conforming_strings = off");
      await expect(
        run(`select ${prefix}'a'${divider}\r\n as value; select 2 as n`),
      ).resolves.toMatchObject([
        { rows: [{ value: "a" }] },
        { rows: [{ n: 2 }] },
      ]);
      await expect(
        run(`select ${prefix}'a'${divider}\n${divider}\n'\\';begin' as value`),
      ).resolves.toMatchObject([{ rows: [{ value: "a';begin" }] }]);
      await expect(
        run(
          `select ${prefix}'a'${divider}\r\n${divider}\n'b\\''; start transaction`,
        ),
      ).rejects.toThrow(/transaction control/);
    }
  });

  it("checks every statement before an analytics batch can have side effects", async () => {
    const { pg, db } = await freshDb();
    const call = vi.fn(() => Promise.resolve(1));
    const run = (text: string) =>
      runPGliteOperation(db, pg, { kind: "exec", sql: text }, call);
    for (const statement of [
      "select ';'; /* outer /*inner*/ */ start transaction",
      "select 1; -- next\n begin transaction; commit",
      "select $body$;begin$body$; prepare /* x */ transaction 'id'",
      "select 'a'';b';end work",
      "select 1; commit and chain",
      "select 1;rollback",
      "select 1;abort",
      "select 1;\vstart transaction",
      "select E'a'\n'b\\''; start transaction",
      "select E'a' -- join\r\n'b\\''; commit",
    ]) {
      await expect(run(statement)).rejects.toThrow(/transaction control/);
    }
    expect(call).not.toHaveBeenCalled();

    for (const statement of [
      "select 'a'';begin'; select 2",
      'select ";rollback";select 2',
      "select $body$;start transaction$body$; select $$;commit$$",
      String.raw`select E'a\';begin'; select 1`,
      "select E'a'\n'\\';begin'",
      "select E'a' -- join\r\n'\\';commit'",
      "select 1 /* ; end */; -- ;rollback\n select 2",
      "prepare transaction_count as select 1; execute transaction_count",
      "create function one() returns int language sql begin atomic select 1; end; select one()",
    ]) {
      await expect(run(statement)).resolves.toBe(1);
    }
  });

  it("identifies a closed group-commit client before offering ownership advice", async () => {
    const pg = new PGlite();
    const storage = createGroupCommitStorage<Schema>({
      pg,
      onUnrecoverable: vi.fn(),
    });
    await sql`select 1`.execute(storage.db);
    await storage.db.destroy();
    const close = vi.spyOn(pg, "close");
    await Promise.all([storage.close(), storage.close()]);
    expect(close).toHaveBeenCalledTimes(1);
    const next = new Kysely<Schema>({ dialect: new HardenedPGliteDialect(pg) });
    try {
      await expect(sql`select 1`.execute(next)).rejects.toThrow(
        /client is closed/i,
      );
    } finally {
      await next.destroy();
    }
  });

  it("waits for the group commit driver's last transaction on a failed build", async () => {
    const pg = new PGlite();
    const db = new Kysely<Schema>({ dialect: new HardenedPGliteDialect(pg) });
    open.push({ db, pg });
    const storage = createGroupCommitStorage<Schema>({
      pg,
      onUnrecoverable: () => undefined,
    });
    await storage.db.transaction().execute(async (transaction) => {
      await sql`create table t (id int)`.execute(transaction);
      await storage.abandon();
      await expect(sql`select 1`.execute(db)).rejects.toThrow("one Kysely");
      await sql`insert into t values (1)`.execute(transaction);
    });
    expect(await db.selectFrom("t").selectAll().execute()).toEqual([{ id: 1 }]);
    await db.destroy();
  });

  it("never lets an unleased inspector hold a transaction across requests", async () => {
    const { db } = await freshDb();
    await expect(
      queryThroughDialect(db, "; -- lead\n /* nested /*inner*/ */ BEGIN"),
    ).rejects.toThrow(/transaction control/);
    expect(await queryThroughDialect(db, "select 1 as n")).toEqual([{ n: 1 }]);
  });

  it("holds the connection through savepoints and refuses an early commit", async () => {
    const { db } = await freshDb();
    await db.transaction().execute(async (trx) => {
      await sql`savepoint point_one`.execute(trx);
      await sql`insert into t values (1)`.execute(trx);
      await sql`rollback /*x*/ work to savepoint point_one`.execute(trx);
      await sql`release savepoint point_one`.execute(trx);
      await expect(sql`/* try */ commit`.execute(trx)).rejects.toThrow(
        /transaction control/,
      );
      await sql`insert into t values (2)`.execute(trx);
    });
    expect(await db.selectFrom("t").selectAll().execute()).toEqual([{ id: 2 }]);
  });

  it("fences a failed connection before the next transaction receives its session", async () => {
    const { db } = await freshDb();
    await db.connection().execute(async (single) => {
      await expect(
        single
          .transaction()
          .setIsolationLevel("snapshot")
          .execute(() => Promise.resolve()),
      ).rejects.toThrow(/snapshot/i);
      await db.transaction().execute(async (trx) => {
        await sql`insert into t values (1)`.execute(trx);
        await expect(
          sql`insert into t values (2)`.execute(single),
        ).rejects.toThrow(/released/);
      });
    });
    expect(await db.selectFrom("t").selectAll().execute()).toEqual([{ id: 1 }]);
  });

  it("honors transaction access mode without leaking it to the next caller", async () => {
    const { db } = await freshDb();
    await expect(
      db
        .transaction()
        .setAccessMode("read only")
        .execute(async (tx) => {
          await tx.insertInto("t").values({ id: 1 }).execute();
        }),
    ).rejects.toThrow(/read-only/);
    await db.insertInto("t").values({ id: 2 }).execute();
    expect(await db.selectFrom("t").selectAll().execute()).toEqual([{ id: 2 }]);
  });

  it("can opt in to a write on a read-only default without changing the default", async () => {
    const { db } = await freshDb();
    await sql`set default_transaction_read_only = on`.execute(db);
    await db
      .transaction()
      .setAccessMode("read write")
      .execute(async (tx) => {
        await tx.insertInto("t").values({ id: 3 }).execute();
      });
    await expect(
      db.insertInto("t").values({ id: 4 }).execute(),
    ).rejects.toThrow(/read-only/);
    expect(await db.selectFrom("t").selectAll().execute()).toEqual([{ id: 3 }]);
  });

  it("returns the only lease after a rejected controlled transaction start", async () => {
    const { db } = await freshDb();
    await expect(
      db.startTransaction().setIsolationLevel("snapshot").execute(),
    ).rejects.toThrow(/snapshot/i);
    expect(await queryThroughDialect(db, "select 1 as n")).toEqual([{ n: 1 }]);
  });

  it("serialises a raw inspector query behind an open transaction", async () => {
    const { db } = await freshDb();

    let inspected: unknown[] | undefined;
    const transaction = db.transaction().execute(async (trx) => {
      await sql`insert into t (id) values (1)`.execute(trx);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(inspected).toBeUndefined();
      return "committed";
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    const inspection = queryThroughDialect(db, "select id from t").then(
      (rows) => {
        inspected = rows;
        return rows;
      },
    );

    await expect(transaction).resolves.toBe("committed");
    await expect(inspection).resolves.toEqual([{ id: 1 }]);
  });

  it("fails loudly instead of hanging when the lease is never returned", async () => {
    const { db } = await freshDb();
    await sql`insert into t select generate_series(1, 100)`.execute(db);

    const iterator = db
      .selectFrom("t")
      .selectAll()
      .stream(10)
      [Symbol.asyncIterator]();
    await iterator.next();

    await expect(sql`select 1 as x`.execute(db)).rejects.toThrow(
      PGliteAcquireTimeoutError,
    );
  });

  it("hands the lease on after a waiter times out", async () => {
    const { db } = await freshDb();

    const holder = db.transaction().execute(async (trx) => {
      await sql`insert into t (id) values (1)`.execute(trx);
      await new Promise((resolve) => setTimeout(resolve, 600));
      return "held";
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    await expect(sql`select 1 as x`.execute(db)).rejects.toThrow(
      PGliteAcquireTimeoutError,
    );
    await expect(holder).resolves.toBe("held");

    const after = await sql<{ x: number }>`select 1 as x`.execute(db);
    expect(after.rows).toEqual([{ x: 1 }]);
  });

  it("lets a waiter wait out a long-held lease by default", async () => {
    const pg = new PGlite();
    await pg.waitReady;
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(pg, { onDiagnostic: () => undefined }),
    });
    open.push({ db, pg });
    await sql`create table t (id int primary key)`.execute(db);

    let release = () => undefined as void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const holder = db.transaction().execute(async (trx) => {
        await sql`insert into t (id) values (1)`.execute(trx);
        await held;
        return "held";
      });
      await vi.advanceTimersByTimeAsync(10);
      const waiter = sql<Row>`select id from t`.execute(db).then(
        (result) => result.rows,
        (error: unknown) => error,
      );

      await vi.advanceTimersByTimeAsync(30 * 60_000);
      release();

      await expect(holder).resolves.toBe("held");
      await expect(waiter).resolves.toEqual([{ id: 1 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a session no rollback can clear, naming the original error", async () => {
    const pg = new PGlite();
    await pg.waitReady;
    await pg.query("create table t (id int primary key)");

    const blockRollback = { value: false };
    const client: PGliteSession = {
      query: (text: string, params?: unknown[]) => {
        if (blockRollback.value && /^\s*rollback/i.test(text)) {
          return Promise.reject(new Error('cannot drop active portal ""'));
        }
        return pg.query(text, params);
      },
      exec: (text: string) => {
        if (blockRollback.value && /^\s*rollback/i.test(text)) {
          return Promise.reject(new Error('cannot drop active portal ""'));
        }
        return pg.exec(text);
      },
      isInTransaction: () => pg.isInTransaction(),
    };
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(client, {
        acquireTimeoutMs: ACQUIRE_TIMEOUT_MS,
        onDiagnostic: () => undefined,
      }),
    });

    blockRollback.value = true;
    const outcome = await db
      .transaction()
      .execute(async (trx) => {
        await sql`insert into t (id) values (1)`.execute(trx);
        throw new Error("JOB-FAILED");
      })
      .then(
        () => "resolved",
        (error: Error) => error.message,
      );

    expect(outcome).toContain("JOB-FAILED");

    const next = await sql`select 1 as x`.execute(db).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(next).toBeInstanceOf(PGliteSessionPoisonedError);
    expect((next as Error).message).toContain("cannot drop active portal");

    blockRollback.value = false;
    const healed = await sql<{ x: number }>`select 1 as x`.execute(db);
    expect(healed.rows).toEqual([{ x: 1 }]);
    await pg.close();
  });

  it("hands the lease on when session recovery itself throws", async () => {
    const pg = new PGlite();
    await pg.waitReady;
    const client: PGliteSession = {
      query: (text: string, params?: unknown[]) => pg.query(text, params),
      exec: (text: string) => pg.exec(text),
      isInTransaction: () => {
        throw new TypeError("isInTransaction is not a function");
      },
    };
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(client, {
        onDiagnostic: () => undefined,
      }),
    });
    open.push({ db, pg });

    const settle = (query: Promise<unknown>) =>
      Promise.race([
        query.then(
          () => "resolved",
          (error: unknown) => error,
        ),
        new Promise((resolve) => setTimeout(() => resolve("hung"), 1000)),
      ]);

    await expect(settle(sql`select 1 / 0`.execute(db))).resolves.not.toBe(
      "hung",
    );
    await expect(
      settle(sql`select 1 as x`.execute(db)),
    ).resolves.toBeInstanceOf(PGliteSessionPoisonedError);
    await expect(
      settle(sql`select 1 as x`.execute(db)),
    ).resolves.toBeInstanceOf(PGliteSessionPoisonedError);
  });

  it("reports a session no rollback can clear to onPoisoned", async () => {
    const pg = new PGlite();
    await pg.waitReady;
    await pg.query("create table t (id int primary key)");
    const blockRollback = { value: false };
    const refuseRollback = (text: string) =>
      blockRollback.value && /^\s*rollback/i.test(text);
    const client: PGliteSession = {
      query: (text: string, params?: unknown[]) =>
        refuseRollback(text)
          ? Promise.reject(new Error('cannot drop active portal ""'))
          : pg.query(text, params),
      exec: (text: string) =>
        refuseRollback(text)
          ? Promise.reject(new Error('cannot drop active portal ""'))
          : pg.exec(text),
      isInTransaction: () => pg.isInTransaction(),
    };
    const poisoned: unknown[] = [];
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(client, {
        onDiagnostic: () => undefined,
        onPoisoned: (cause) => poisoned.push(cause),
      }),
    });
    open.push({ db, pg });

    blockRollback.value = true;
    await db
      .transaction()
      .execute(async (trx) => {
        await sql`insert into t (id) values (1)`.execute(trx);
        throw new Error("JOB-FAILED");
      })
      .catch(() => undefined);
    await expect(sql`select 1 as x`.execute(db)).rejects.toThrow(
      PGliteSessionPoisonedError,
    );

    expect(poisoned).toHaveLength(1);
  });

  it("never replays a failed statement as its own autocommit statement", async () => {
    const { pg, db } = await freshDb();

    await pg.query("BEGIN");
    await pg.query("select 1 / 0").catch(() => undefined);
    expect(pg.isInTransaction()).toBe(true);

    const write = await sql`insert into t (id) values (42)`.execute(db).then(
      () => "committed",
      (error: Error) => error.message,
    );
    expect(write).toContain("current transaction is aborted");

    const rows = await sql<Row>`select id from t`.execute(db);
    expect(rows.rows).toEqual([]);
  });

  it("classifies maintenance and DDL as long-running, reads and writes as not", () => {
    for (const statement of [
      "vacuum full reactor.operations",
      "  ANALYZE reactor.operations",
      "create index idx on t (id)",
      "alter table t add column x int",
      "drop table t",
      "checkpoint",
      "truncate t",
    ]) {
      expect(isLongRunningStatement(statement)).toBe(true);
    }
    for (const statement of [
      "select id from t",
      "insert into t (id) values (1)",
      "update t set id = 2",
      "delete from t",
      "begin",
      "select 1 as __commit_guard; commit",
    ]) {
      expect(isLongRunningStatement(statement)).toBe(false);
    }
  });

  it("commits a healthy transaction", async () => {
    const { db } = await freshDb();

    await expect(
      db.transaction().execute(async (trx) => {
        await sql`insert into t (id) values (7)`.execute(trx);
        return "ok";
      }),
    ).resolves.toBe("ok");

    const rows = await sql<Row>`select id from t`.execute(db);
    expect(rows.rows).toEqual([{ id: 7 }]);
  });
});

type LockedSession = {
  session: PGliteSession;
  /** The next matching call takes the lock and never settles, like a dead wasm call. */
  kill: (pattern: RegExp | undefined) => void;
  /** Matching calls hold the lock for `delayMs` first, like a slow call over a worker proxy. */
  slow: (pattern: RegExp | undefined, delayMs: number) => void;
  /** Rejects the dead call late and frees the lock. */
  revive: () => void;
  /** Calls the dialect has issued so far. */
  issued: () => number;
};

/** Every call runs under one FIFO lock, as PGlite's own query and exec do. */
function lockedSession(pg: PGlite): LockedSession {
  let killPattern: RegExp | undefined = undefined;
  let slowPattern: RegExp | undefined = undefined;
  let slowDelayMs = 0;
  let issued = 0;
  let dead: ((error: unknown) => void) | undefined = undefined;
  let lock: Promise<unknown> = Promise.resolve();

  function run<T>(text: string, call: () => Promise<T>): Promise<T> {
    issued += 1;
    const result = lock.then((): Promise<T> => {
      if (killPattern?.test(text)) {
        killPattern = undefined;
        return new Promise<T>((_resolve, reject) => {
          dead = reject;
        });
      }
      if (slowPattern?.test(text)) {
        return new Promise<void>((resolve) =>
          setTimeout(resolve, slowDelayMs),
        ).then(call);
      }
      return call();
    });
    lock = result.catch(() => undefined);
    return result;
  }

  return {
    session: {
      query: (text: string, params?: unknown[]) =>
        run(text, () => pg.query(text, params)),
      exec: (text: string) => run(text, () => pg.exec(text)),
      isInTransaction: () => pg.isInTransaction(),
    },
    kill: (pattern) => {
      killPattern = pattern;
    },
    slow: (pattern, delayMs) => {
      slowPattern = pattern;
      slowDelayMs = delayMs;
    },
    revive: () => {
      dead?.(new Error("LATE-SETTLEMENT"));
      dead = undefined;
    },
    issued: () => issued,
  };
}

/** Fails within `withinMs` and issues no SQL, because the session is known dead. */
async function expectFastRefusal(
  db: Kysely<Schema>,
  locked: LockedSession,
  withinMs = 100,
): Promise<void> {
  const before = locked.issued();
  const startedAt = Date.now();
  await expect(sql`select 1 as x`.execute(db)).rejects.toThrow(
    PGliteSessionPoisonedError,
  );
  expect(Date.now() - startedAt).toBeLessThan(withinMs);
  expect(locked.issued()).toBe(before);
}

describe("HardenedPGliteDialect statement deadline", () => {
  const STATEMENT_TIMEOUT_MS = 60;

  async function deadlinedDb(
    overrides: {
      statementTimeoutMs?: number;
      onDiagnostic?: (message: string) => void;
    } = {},
  ): Promise<{ pg: PGlite; db: Kysely<Schema>; locked: LockedSession }> {
    const pg = new PGlite();
    await pg.waitReady;
    await pg.query("create table t (id int primary key)");
    const locked = lockedSession(pg);
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(locked.session, {
        statementTimeoutMs:
          overrides.statementTimeoutMs ?? STATEMENT_TIMEOUT_MS,
        recoveryTimeoutMs: 500,
        onDiagnostic: overrides.onDiagnostic ?? (() => undefined),
      }),
    });
    open.push({ db, pg });
    return { pg, db, locked };
  }

  it("lets a long synchronous statement finish instead of killing it", async () => {
    const pg = new PGlite();
    await pg.waitReady;
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(pg, {
        statementTimeoutMs: 200,
        onDiagnostic: () => undefined,
      }),
    });
    open.push({ db, pg });
    await sql`create table t (id int primary key)`.execute(db);

    await sql`insert into t (id) select 1 from pg_sleep(1)`.execute(db);
    await expect(
      db.transaction().execute(async (trx) => {
        await sql`insert into t (id) select 2 from pg_sleep(1)`.execute(trx);
        return "ok";
      }),
    ).resolves.toBe("ok");

    const rows = await sql<Row>`select id from t order by id`.execute(db);
    expect(rows.rows).toEqual([{ id: 1 }, { id: 2 }]);
  }, 10_000);

  it("fails a never-settling statement and refuses the session without issuing more SQL", async () => {
    const { db, locked } = await deadlinedDb();

    locked.kill(/^select id from t/i);
    const hung = await sql<Row>`select id from t`.execute(db).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(hung).toBeInstanceOf(PGliteSessionPoisonedError);
    expect((hung as PGliteSessionPoisonedError).cause).toBeInstanceOf(
      PGliteStatementTimeoutError,
    );
    await expectFastRefusal(db, locked);
    await expectFastRefusal(db, locked);
    await db.destroy();
    const next = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(locked.session),
    });
    await expectFastRefusal(next, locked);
    await next.destroy();
  });

  it("reports a dead session to onPoisoned once", async () => {
    const pg = new PGlite();
    await pg.waitReady;
    await pg.query("create table t (id int primary key)");
    const locked = lockedSession(pg);
    const poisoned: unknown[] = [];
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(locked.session, {
        statementTimeoutMs: STATEMENT_TIMEOUT_MS,
        onDiagnostic: () => undefined,
        onPoisoned: (cause) => poisoned.push(cause),
      }),
    });
    open.push({ db, pg });

    locked.kill(/^select id from t/i);
    await expect(sql<Row>`select id from t`.execute(db)).rejects.toThrow(
      PGliteSessionPoisonedError,
    );
    await expectFastRefusal(db, locked);

    expect(poisoned).toHaveLength(1);
    expect(poisoned[0]).toBeInstanceOf(PGliteStatementTimeoutError);
  });

  it("ignores the late settlement of an abandoned statement", async () => {
    const diagnostics: string[] = [];
    const { db, locked } = await deadlinedDb({
      onDiagnostic: (message) => diagnostics.push(message),
    });

    locked.kill(/^insert into t/i);
    await expect(
      sql`insert into t (id) values (1)`.execute(db),
    ).rejects.toThrow(PGliteSessionPoisonedError);

    locked.revive();
    await new Promise((resolve) => setTimeout(resolve, 10));

    await expectFastRefusal(db, locked);
    expect(
      diagnostics.filter((message) => message.includes("never settled")),
    ).toHaveLength(1);
  });

  it("does not fire on a slow statement that settles, or on a long transaction", async () => {
    const diagnostics: string[] = [];
    const { db, locked } = await deadlinedDb({
      statementTimeoutMs: 400,
      onDiagnostic: (message) => diagnostics.push(message),
    });

    locked.slow(/^insert into t/i, 120);
    await expect(
      db.transaction().execute(async (trx) => {
        await sql`insert into t (id) values (1)`.execute(trx);
        await sql`insert into t (id) values (2)`.execute(trx);
        await sql`insert into t (id) values (3)`.execute(trx);
        return "ok";
      }),
    ).resolves.toBe("ok");

    expect(diagnostics).toEqual([]);
    const rows = await sql<Row>`select id from t order by id`.execute(db);
    expect(rows.rows).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it("fails fast after a COMMIT that never settles", async () => {
    const { db, locked } = await deadlinedDb();

    locked.kill(/__commit_guard/);
    const outcome = await db
      .transaction()
      .execute(async (trx) => {
        await sql`insert into t (id) values (1)`.execute(trx);
        return "ok";
      })
      .then(
        () => undefined,
        (error: unknown) => error,
      );

    expect(outcome).toBeInstanceOf(PGliteSessionPoisonedError);
    await expectFastRefusal(db, locked);
  }, 10_000);

  it("fails fast after a ROLLBACK that never settles, keeping the job's error", async () => {
    const { db, locked } = await deadlinedDb();

    locked.kill(/^\s*rollback/i);
    const startedAt = Date.now();
    const outcome = await db
      .transaction()
      .execute(async (trx) => {
        await sql`insert into t (id) values (1)`.execute(trx);
        throw new Error("JOB-FAILED");
      })
      .then(
        () => "resolved",
        (error: Error) => error.message,
      );
    expect(outcome).toContain("JOB-FAILED");
    expect(Date.now() - startedAt).toBeLessThan(400);

    await expectFastRefusal(db, locked);
  }, 10_000);

  it("bounds the BEGIN retried after an aborted-transaction recovery", async () => {
    const pg = new PGlite();
    await pg.waitReady;
    let begins = 0;
    let issued = 0;
    const session: PGliteSession = {
      query: (text: string, params?: unknown[]) => {
        issued += 1;
        if (/^\s*(begin|start transaction)/i.test(text)) {
          begins += 1;
          if (begins === 1) {
            return Promise.reject(
              new Error(
                "current transaction is aborted, commands ignored until end of transaction block",
              ),
            );
          }
          return new Promise(() => undefined);
        }
        return pg.query(text, params);
      },
      exec: (text: string) => {
        issued += 1;
        return pg.exec(text);
      },
      isInTransaction: () => false,
    };
    const db = new Kysely<Schema>({
      dialect: new HardenedPGliteDialect(session, {
        statementTimeoutMs: 60,
        recoveryTimeoutMs: 500,
        onDiagnostic: () => undefined,
      }),
    });
    open.push({ db, pg });

    const outcome = await db
      .transaction()
      .execute(() => Promise.resolve("never reached"))
      .then(
        () => undefined,
        (error: unknown) => error,
      );

    expect(begins).toBe(2);
    expect(outcome).toBeInstanceOf(PGliteSessionPoisonedError);

    const before = issued;
    await expect(sql`select 1 as x`.execute(db)).rejects.toThrow(
      PGliteSessionPoisonedError,
    );
    expect(issued).toBe(before);
  }, 10_000);
});
