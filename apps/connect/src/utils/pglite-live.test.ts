import { PGlite } from "@electric-sql/pglite";
import {
  HardenedPGliteDialect,
  PGliteSessionPoisonedError,
  PGliteStatementTimeoutError,
} from "@powerhousedao/reactor";
import { Kysely, sql } from "kysely";
import { describe, expect, it, vi } from "vitest";
import { loadPGliteModule, SUPPORTED_PG_MAJORS } from "./pglite-major.js";
import {
  borrowRelationalSession,
  loadPgLive,
  queuedLive,
} from "./pglite-live.js";

describe("the native session shared by analytics and live queries", () => {
  it.each(SUPPORTED_PG_MAJORS)(
    "rolls back an open analytics batch on PG%s before admitting the next write",
    async (major) => {
      const { PGlite } = await loadPGliteModule(major);
      const pg = new PGlite();
      const db = new Kysely<unknown>({
        dialect: new HardenedPGliteDialect(pg),
      });
      const raw = borrowRelationalSession(pg, () => db);
      try {
        const results = await raw.exec(
          "create table data (id int); select $$;begin$$ as txt;",
        );
        expect(results[1].rows).toEqual([{ txt: ";begin" }]);
        await expect(raw.exec("select 1; start transaction")).rejects.toThrow(
          /transaction control/,
        );
        await expect(raw.exec("select 1; begin")).rejects.toThrow(
          /transaction control/,
        );
        for (const text of [
          "select 1;\vstart transaction",
          "select E'a'\n'b\\''; start transaction",
        ]) {
          await expect(raw.exec(text)).rejects.toThrow(/transaction control/);
        }
        await expect(raw.query("\vstart transaction")).rejects.toThrow(
          /transaction control/,
        );
        await expect(
          sql.raw("\vstart transaction").execute(db),
        ).rejects.toThrow(/transaction control/);
        await raw.exec("set standard_conforming_strings = off");
        await expect(
          raw.exec("select 'a\\''; start transaction"),
        ).rejects.toThrow(/transaction control/);
        await raw.exec("reset standard_conforming_strings");
        await sql`insert into data values (1)`.execute(db);
        expect(pg.isInTransaction()).toBe(false);
        expect((await raw.query("select * from data")).rows).toEqual([
          { id: 1 },
        ]);
      } finally {
        await db.destroy();
        await pg.close();
      }
    },
    20000,
  );

  it.each(SUPPORTED_PG_MAJORS)(
    "keeps the other listeners on a shared watch until the last unsubscribe on PG%s",
    async (major) => {
      const { PGlite } = await loadPGliteModule(major);
      const { live } = await loadPgLive(major);
      const pg = await PGlite.create({
        extensions: { live: queuedLive(live, () => db) },
      });
      const db: Kysely<unknown> = new Kysely<unknown>({
        dialect: new HardenedPGliteDialect(pg),
      });
      const raw = borrowRelationalSession(pg, () => db);
      try {
        await raw.exec("create table data (id int primary key)");
        const first = vi.fn();
        const second = vi.fn();
        const rows = await pg.live.query("select id from data", [], first);
        rows.subscribe(second);
        await rows.unsubscribe(first);
        await rows.unsubscribe(vi.fn());
        const changes = await pg.live.changes("select id from data", [], "id");
        changes.subscribe(first);
        changes.subscribe(second);
        await changes.unsubscribe(first);
        const incremental = await pg.live.incrementalQuery(
          "select id from data",
          [],
          "id",
          first,
        );
        incremental.subscribe(second);
        await incremental.unsubscribe(first);
        first.mockClear();
        await raw.exec("insert into data values (4)");
        await vi.waitFor(() => expect(second).toHaveBeenCalledTimes(3));
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledWith([
          expect.objectContaining({ id: 4, __op__: "INSERT" }),
        ]);
        expect(second).toHaveBeenCalledWith(
          expect.objectContaining({ rows: [{ id: 4 }] }),
        );
        for (const watch of [rows, changes, incremental]) {
          await watch.unsubscribe(second);
          expect(() => watch.subscribe(first)).toThrow(/active/);
        }
      } finally {
        await db.destroy();
        await pg.close();
      }
    },
    20000,
  );

  it.each(SUPPORTED_PG_MAJORS)(
    "suppresses initial results if the signal aborts before registration on PG%s",
    async (major) => {
      const { PGlite } = await loadPGliteModule(major);
      const { live } = await loadPgLive(major);
      const pg = await PGlite.create({
        extensions: { live: queuedLive(live, () => db) },
      });
      const db: Kysely<unknown> = new Kysely<unknown>({
        dialect: new HardenedPGliteDialect(pg),
      });
      try {
        await sql`create table data (id int primary key)`.execute(db);
        const controller = new AbortController();
        const callback = vi.fn();
        const watch = pg.live.query({
          query: "select id from data",
          callback,
          signal: controller.signal,
        });
        controller.abort();
        expect((await watch).initialResults.rows).toEqual([]);
        expect(callback).not.toHaveBeenCalled();
      } finally {
        await db.destroy();
        await pg.close();
      }
    },
    20000,
  );

  it.each(SUPPORTED_PG_MAJORS)(
    "observes detached refresh and abort failures without swallowing explicit calls on PG%s",
    async (major) => {
      const { PGlite } = await loadPGliteModule(major);
      const { live } = await loadPgLive(major);
      const pg = await PGlite.create({
        extensions: { live: queuedLive(live, () => db) },
      });
      const db: Kysely<unknown> = new Kysely<unknown>({
        dialect: new HardenedPGliteDialect(pg, { onDiagnostic: vi.fn() }),
      });
      const raw = borrowRelationalSession(pg, () => db);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        await raw.exec("create table data (id int primary key)");
        const controller = new AbortController();
        const rows: unknown[] = [];
        const [first, second] = await Promise.all([
          pg.live.query({
            query: "select id from data",
            signal: controller.signal,
            callback: (result) => rows.push(result.rows),
          }),
          pg.live.query("select id from data where id > 3", [], vi.fn()),
        ]);
        const failure = new Error("session retired");
        const query = vi.spyOn(pg, "query").mockRejectedValueOnce(failure);
        await raw.exec("insert into data values (1)");
        await vi.waitFor(() =>
          expect(warn).toHaveBeenCalledWith(
            "PGlite live query refresh failed",
            failure,
          ),
        );
        await first.refresh();
        expect(rows.at(-1)).toEqual([{ id: 1 }]);
        query.mockRejectedValueOnce(failure);
        await expect(second.refresh()).rejects.toBe(failure);
        await second.unsubscribe();
        await db.destroy();
        controller.abort();
        await vi.waitFor(() =>
          expect(warn).toHaveBeenCalledWith(
            "PGlite live query unsubscribe failed",
            expect.any(Error),
          ),
        );
      } finally {
        vi.restoreAllMocks();
        await db.destroy();
        await pg.close();
      }
    },
    20000,
  );

  it.each(SUPPORTED_PG_MAJORS)(
    "keeps concurrent change and incremental query listeners separate on PG%s",
    async (major) => {
      const { PGlite } = await loadPGliteModule(major);
      const { live } = await loadPgLive(major);
      const pg = await PGlite.create({
        extensions: { live: queuedLive(live, () => db) },
      });
      const db: Kysely<unknown> = new Kysely({
        dialect: new HardenedPGliteDialect(pg),
      });
      const raw = borrowRelationalSession(pg, () => db);
      try {
        await raw.exec(
          "create table data (id int primary key); create table other (id int primary key)",
        );
        const rows: unknown[] = [];
        const changes: unknown[] = [];
        await expect(pg.live.query("select * from absent")).rejects.toThrow(
          /absent/,
        );
        const [increments, deltas] = await Promise.all([
          pg.live.incrementalQuery(
            "select id from data order by id",
            [],
            "id",
            ({ rows: next }) => rows.push(next),
          ),
          pg.live.changes({
            query: "select id from other order by id",
            key: "id",
            callback: (next) => changes.push(next),
          }),
        ]);
        await raw.exec(
          "insert into data values (5); insert into other values (9)",
        );
        await vi.waitFor(() => {
          expect(rows.at(-1)).toEqual([{ id: 5 }]);
          expect(changes.at(-1)).toEqual([
            expect.objectContaining({ id: 9, __op__: "INSERT" }),
          ]);
        });
        await increments.unsubscribe();
        await raw.exec(
          "insert into data values (7); insert into other values (11)",
        );
        await vi.waitFor(() =>
          expect(changes.at(-1)).toContainEqual(
            expect.objectContaining({ id: 11 }),
          ),
        );
        expect(rows.at(-1)).toEqual([{ id: 5 }]);
        await deltas.unsubscribe();
      } finally {
        await db.destroy();
        await pg.close();
      }
    },
    20000,
  );

  it.each(["query", "exec", "transaction", "listen", "unlisten"] as const)(
    "retires the session when %s stalls and refuses queued work before a late completion",
    async (method) => {
      const pg = new PGlite();
      await pg.waitReady;
      const poisoned = vi.fn();
      const db = new Kysely<unknown>({
        dialect: new HardenedPGliteDialect(pg, {
          statementTimeoutMs: 80,
          onPoisoned: poisoned,
          onDiagnostic: vi.fn(),
        }),
      });
      const raw = borrowRelationalSession(pg, () => db);
      if (method === "transaction") await pg.exec("create table data (id int)");
      const entered = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const stall = async () => {
        entered.resolve();
        await resume.promise;
      };
      const operation = async () => {
        switch (method) {
          case "query":
            vi.spyOn(pg, "query").mockImplementationOnce(async () => {
              await stall();
              return { rows: [], fields: [] };
            });
            return raw.query("select 1");
          case "exec":
            vi.spyOn(pg, "exec").mockImplementationOnce(async () => {
              await stall();
              return [];
            });
            return raw.exec("select 1; select 2");
          case "transaction":
            return raw.transaction(async (tx) => {
              await tx.exec("insert into data values (1)");
              await stall();
              await tx.exec("insert into data values (2)");
            });
          case "listen":
            vi.spyOn(pg, "listen").mockImplementationOnce(async () => {
              await stall();
              return async () => {};
            });
            return raw.listen("events", vi.fn());
          case "unlisten": {
            vi.spyOn(pg, "listen").mockResolvedValueOnce(stall);
            const stop = await raw.listen("events", vi.fn());
            return stop();
          }
        }
      };
      const blocked = operation().catch((error: unknown) => error);
      try {
        await Promise.race([entered.promise, blocked]);
        const next = sql`select 2`.execute(db).catch((error: unknown) => error);
        await vi.waitFor(() => expect(poisoned).toHaveBeenCalledTimes(1), {
          timeout: 1000,
        });
        expect(await blocked).toBeInstanceOf(PGliteSessionPoisonedError);
        expect(poisoned).toHaveBeenCalledWith(
          expect.any(PGliteStatementTimeoutError),
        );
        expect(await next).toBeInstanceOf(PGliteSessionPoisonedError);
        resume.resolve();
        if (method === "transaction") {
          expect((await pg.query("select * from data")).rows).toEqual([]);
        }
        await expect(raw.exec("select 3")).rejects.toBeInstanceOf(
          PGliteSessionPoisonedError,
        );
        expect(poisoned).toHaveBeenCalledTimes(1);
      } finally {
        resume.resolve();
        await blocked;
        vi.restoreAllMocks();
        await db.destroy();
        await pg.close();
      }
    },
    20000,
  );
});
