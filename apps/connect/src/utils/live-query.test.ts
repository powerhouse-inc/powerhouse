import type { PGliteInterface } from "@electric-sql/pglite";
import type { LiveQueryResults } from "@electric-sql/pglite/live";
import { HardenedPGliteDialect } from "@powerhousedao/reactor";
import { Kysely } from "kysely";
import { describe, expect, it, vi } from "vitest";
import {
  borrowRelationalSession,
  loadPgLive,
  queuedLive,
} from "./pglite-live.js";
import { loadPGliteModule, SUPPORTED_PG_MAJORS } from "./pglite-major.js";

type Row = { id: number };

const subscriptionResources = `
  select relname as name from pg_class
  where relnamespace = pg_my_temp_schema() and starts_with(relname, 'live_query_')
  union all select name from pg_prepared_statements where starts_with(name, 'live_query_')
  union all select pg_listening_channels()
`;

function pauseAfterRead(pg: PGliteInterface, until: Promise<void>) {
  const entered = Promise.withResolvers<void>();
  const query = pg.query.bind(pg);
  vi.spyOn(pg, "query").mockImplementationOnce(async (...args) => {
    const result = await query(...args);
    entered.resolve();
    await until;
    return result;
  });
  return entered.promise;
}

describe.each(SUPPORTED_PG_MAJORS)("managed live reads on PG%s", (major) => {
  async function open() {
    const { PGlite } = await loadPGliteModule(major);
    const { live } = await loadPgLive(major);
    const pg = await PGlite.create({
      extensions: { live: queuedLive(live, () => db) },
    });
    const onPoisoned = vi.fn();
    const onDiagnostic = vi.fn();
    const db: Kysely<unknown> = new Kysely({
      dialect: new HardenedPGliteDialect(pg, { onDiagnostic, onPoisoned }),
    });
    const raw = borrowRelationalSession(pg, () => db);
    return {
      pg,
      db,
      raw,
      onPoisoned,
      onDiagnostic,
      close: async () => {
        vi.restoreAllMocks();
        await db.destroy();
        await pg.close();
      },
    };
  }

  it("delivers the matching rows and count before refresh resolves, including an empty page", async () => {
    const { pg, raw, close } = await open();
    try {
      await raw.exec("set test.size='1'");
      const received: LiveQueryResults<Row>[] = [];
      const watch = await pg.live.query<Row>({
        query:
          "select id from generate_series($1::int,current_setting('test.size')::int) as series(id) order by id;",
        params: [1],
        offset: 0,
        limit: 1,
        callback: (r) => received.push(r),
      });
      expect(watch.initialResults).toMatchObject({
        totalCount: 1,
        rows: [{ id: 1 }],
      });
      await raw.exec("set test.size='5'");
      await watch.refresh({ offset: 2, limit: 2 });
      expect(received).toHaveLength(2);
      expect(received.at(-1)).toMatchObject({
        totalCount: 5,
        rows: [{ id: 3 }, { id: 4 }],
        offset: 2,
        limit: 2,
      });
      await watch.refresh({ offset: 7 });
      expect(received.at(-1)).toMatchObject({
        totalCount: 5,
        rows: [],
        offset: 7,
        limit: 2,
      });
      await watch.unsubscribe();
    } finally {
      await close();
    }
  }, 20000);

  it("converges after a burst, keeps window parameters and stops on unsubscribe", async () => {
    const { pg, raw, close } = await open();
    try {
      await raw.exec("create table data (id int primary key)");
      const query = "select id from data where id >= $1::int order by id";
      const results: LiveQueryResults<Row>[] = [];
      const watch = await pg.live.query<Row>({
        query,
        params: [2],
        offset: 2,
        limit: 3,
      });
      watch.subscribe((next) => results.push(next));
      await Promise.all(
        Array.from({ length: 32 }, (_, id) =>
          raw.query("insert into data values ($1)", [id]),
        ),
      );
      await vi.waitFor(() =>
        expect(results.at(-1)).toMatchObject({
          totalCount: 30,
          rows: [{ id: 4 }, { id: 5 }, { id: 6 }],
        }),
      );
      expect(results.length).toBeLessThan(32);
      await expect(watch.refresh({ offset: -1 })).rejects.toThrow(/offset/);
      await watch.unsubscribe();
      const seen = results.length;
      await raw.exec("delete from data");
      await raw.query("select 1");
      expect(results.length).toEqual(seen);
    } finally {
      await close();
    }
  }, 20000);

  it("refreshes the relation bound at registration when the session search path changes", async () => {
    const { pg, raw, close } = await open();
    try {
      await raw.exec(
        "create schema other; create table data(id int primary key);create table other.data(id int primary key);insert into data values (1);insert into other.data values (2)",
      );
      const seen: unknown[] = [];
      const watch = await pg.live.query<Row>(
        "select id from data",
        [],
        (result) => seen.push(result.rows),
      );
      const second = await pg.live.query<Row>({
        query: "select id from data; -- shelf",
        offset: 0,
        limit: 1,
        callback: (result) => seen.push(result.rows),
      });
      await raw.exec("set search_path = other,public");
      await watch.refresh();
      await second.refresh();
      expect(seen).toEqual(Array.from({ length: 4 }, () => [{ id: 1 }]));
      await Promise.all([watch.unsubscribe(), second.unsubscribe()]);
      expect(
        (
          await raw.query(
            "select name from pg_prepared_statements where name like 'live_query_%'",
          )
        ).rows,
      ).toEqual([]);
    } finally {
      await close();
    }
  }, 20000);

  it("does not deliver a result if unsubscribe starts while PostgreSQL is reading", async () => {
    const { pg, raw, close } = await open();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    try {
      await raw.exec("create table data (id int primary key)");
      const listener = vi.fn();
      const watch = await pg.live.query<Row>(
        "select id from data",
        [],
        listener,
      );
      const query = pg.query.bind(pg);
      vi.spyOn(pg, "query").mockImplementationOnce(async (...args) => {
        entered.resolve();
        await resume.promise;
        return query(...args);
      });
      const read = watch.refresh();
      await entered.promise;
      const stop = watch.unsubscribe();
      resume.resolve();
      await Promise.all([read, stop]);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      resume.resolve();
      await close();
    }
  }, 20000);

  it("can refresh and stop after PostgreSQL discards the prepared statements", async () => {
    const { pg, raw, close } = await open();
    try {
      await raw.exec(
        "create table data (id int primary key);insert into data values (1)",
      );
      const received: unknown[] = [];
      const watch = await pg.live.query<Row>("select id from data", [], (r) =>
        received.push(r.rows),
      );
      await raw.exec("deallocate all");
      await watch.refresh();
      expect(received).toEqual([[{ id: 1 }], [{ id: 1 }]]);
      await watch.unsubscribe();
      expect(
        (
          await raw.query(
            "select viewname from pg_views where schemaname like 'pg_temp_%' and viewname like 'live_query_%'",
          )
        ).rows,
      ).toEqual([]);
      expect((await raw.query("select pg_listening_channels()")).rows).toEqual(
        [],
      );
    } finally {
      await close();
    }
  }, 20000);

  it("continues both sides of an incremental diff after deallocation", async () => {
    const { pg, raw, close } = await open();
    try {
      await raw.exec(
        "create table data (id int primary key, label text); insert into data values (1, 'a')",
      );
      const query = "select * from data order by id";
      const deltas = vi.fn();
      const rows = vi.fn();
      const changes = await pg.live.changes(query, [], "id", deltas);
      const incremental = await pg.live.incrementalQuery(query, [], "id", rows);
      await raw.exec("deallocate all");
      await Promise.all([changes.refresh(), incremental.refresh()]);
      expect(deltas).toHaveBeenLastCalledWith([]);
      await raw.exec("update data set label = 'b'");
      await vi.waitFor(() => {
        expect(deltas).toHaveBeenLastCalledWith([
          expect.objectContaining({ id: 1, label: "b", __op__: "UPDATE" }),
        ]);
        expect(rows).toHaveBeenLastCalledWith(
          expect.objectContaining({ rows: [{ id: 1, label: "b" }] }),
        );
      });
      await raw.exec("deallocate all; delete from data");
      await vi.waitFor(() => {
        expect(deltas).toHaveBeenLastCalledWith([
          expect.objectContaining({ id: 1, __op__: "DELETE" }),
        ]);
        expect(rows).toHaveBeenLastCalledWith(
          expect.objectContaining({ rows: [] }),
        );
      });
      await Promise.all([changes.unsubscribe(), incremental.unsubscribe()]);
      expect((await raw.query(subscriptionResources)).rows).toEqual([]);
    } finally {
      await close();
    }
  }, 20000);

  it("releases the subscription when the initial callback throws", async () => {
    const { pg, raw, close } = await open();
    try {
      await raw.exec("create table data (id int primary key)");
      const error = new Error("initial results rejected");
      const callback = () => {
        throw error;
      };
      const options = { query: "select * from data", key: "id", callback };
      for (const register of [
        () => pg.live.query(options),
        () => pg.live.changes(options),
        () => pg.live.incrementalQuery(options),
      ]) {
        await expect(register()).rejects.toBe(error);
        expect((await raw.query(subscriptionResources)).rows).toEqual([]);
      }
    } finally {
      await close();
    }
  }, 20000);

  it("finishes an active refresh before closing the session and suppresses its result", async () => {
    const { pg, db, raw } = await open();
    const resume = Promise.withResolvers<void>();
    try {
      await raw.exec("create table data (id int primary key)");
      const listener = vi.fn();
      const watch = await pg.live.query("select id from data", [], listener);
      const entered = pauseAfterRead(pg, resume.promise);
      const send = pg.execProtocol.bind(pg);
      vi.spyOn(pg, "execProtocol").mockImplementation((message, options) => {
        if (pg.closed) throw new Error("protocol access after close");
        return send(message, options);
      });
      const refreshing = watch.refresh();
      await entered;
      await db.destroy();
      const closing = pg.close();
      await vi.waitFor(() => expect(pg.ready).toBe(false));
      resume.resolve();
      await Promise.all([refreshing, closing]);
      expect(pg.closed).toBe(true);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      resume.resolve();
      vi.restoreAllMocks();
      await db.destroy();
      if (pg.ready) await pg.close();
    }
  }, 20000);

  it("refuses queued live and ordinary reads on close without poisoning the owner", async () => {
    const { pg, db, raw, onPoisoned, onDiagnostic } = await open();
    const resume = Promise.withResolvers<void>();
    try {
      await raw.exec("create table data (id int primary key)");
      const callback = vi.fn();
      const options = { query: "select id from data", key: "id", callback };
      const watch = await pg.live.query(options);
      const changes = await pg.live.changes(options);
      const incremental = await pg.live.incrementalQuery(options);
      const entered = pauseAfterRead(pg, resume.promise);
      const active = watch.refresh();
      await entered;
      const waiting = Promise.all(
        [
          watch.refresh(),
          changes.refresh(),
          incremental.refresh(),
          raw.query("select 1"),
        ].map((query) => expect(query).rejects.toThrow(/closing|closed/i)),
      );
      const closing = pg.close();
      await vi.waitFor(() => expect(pg.ready).toBe(false));
      resume.resolve();
      await Promise.all([active, closing, waiting]);
      expect(onPoisoned).not.toHaveBeenCalled();
      expect(onDiagnostic).not.toHaveBeenCalled();
      expect(callback).toHaveBeenCalledTimes(3);
    } finally {
      resume.resolve();
      vi.restoreAllMocks();
      await db.destroy();
      if (pg.ready) await pg.close();
    }
  }, 20000);

  it("binds only SQL parameters, preserving placeholder text inside literals and comments", async () => {
    const { pg, raw, close } = await open();
    try {
      await raw.exec(
        "create table data (id int primary key); insert into data values (1)",
      );
      const query = `select id, 'costs $5' as price, '50% off $1' as label,
        $tag$costs $9$tag$ as note, $2::text as bound
        from data /* $3 /* $4 */ */ where id = $1::int -- $6
      `;
      const options = { query, params: [1, "a '$1' %"], key: "id" };
      const expected = await raw.query(query, options.params);
      const rows = await pg.live.query(options);
      const changes = await pg.live.changes(options);
      const incremental = await pg.live.incrementalQuery(options);
      expect(rows.initialResults.rows).toEqual(expected.rows);
      expect(incremental.initialResults.rows).toEqual(expected.rows);
      expect(changes.initialChanges).toEqual([
        expect.objectContaining(expected.rows[0]),
      ]);
      await Promise.all([
        rows.unsubscribe(),
        changes.unsubscribe(),
        incremental.unsubscribe(),
      ]);

      await raw.exec("set standard_conforming_strings = off");
      const escaped = await pg.live.query(
        "select 'it\\'s $5' as price, $1::int as id",
        [1],
      );
      expect(escaped.initialResults.rows).toEqual([
        { price: "it's $5", id: 1 },
      ]);
      await escaped.unsubscribe();
    } finally {
      await close();
    }
  }, 20000);

  it("preserves percent signs and modulo operators when binding live parameters", async () => {
    const { pg, raw, close } = await open();
    try {
      await raw.exec(
        "create table data (id int primary key, label text); insert into data values (1, 'a%'), (2, 'a%'), (3, 'b')",
      );
      const query =
        "select id, '100%' as note from data where id % 2 = $2::int and label like 'a%' and label = $1::text and id >= $2::int";
      const options = { query, params: ["a%", 1], key: "id" };
      const rows = await pg.live.query(options);
      const changes = await pg.live.changes(options);
      const incremental = await pg.live.incrementalQuery(options);
      const row = { id: 1, note: "100%" };
      expect(rows.initialResults.rows).toEqual([row]);
      expect(incremental.initialResults.rows).toEqual([row]);
      expect(changes.initialChanges).toEqual([expect.objectContaining(row)]);
      await Promise.all([
        rows.unsubscribe(),
        changes.unsubscribe(),
        incremental.unsubscribe(),
      ]);
    } finally {
      await close();
    }
  }, 20000);
});
