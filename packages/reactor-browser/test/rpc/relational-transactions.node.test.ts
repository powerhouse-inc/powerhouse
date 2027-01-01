import { PGlite } from "@electric-sql/pglite";
import {
  HardenedPGliteDialect,
  type IReactorClient,
} from "@powerhousedao/reactor";
import { createPortTransport, MessageRouter } from "@powerhousedao/reactor/rpc";
import { Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { relationalKysely } from "../../src/relational/utils/relational-dialect.js";
import { ReactorHost } from "../../src/rpc/reactor-host.js";
import { createRelationalPgliteProxy } from "../../src/rpc/relational-db-proxy.js";
import { RELATIONAL_LEASE_MS } from "../../src/rpc/relational-transactions.js";

type Schema = { items: { id: number } };
const cleanup: Array<() => void> = [];
let pg: PGlite;
let database: Kysely<unknown>;
let host: ReactorHost;
function connect() {
  const { port1, port2 } = new MessageChannel();
  const disconnect = host.connectPort(port1);
  const router = new MessageRouter();
  router.attach(createPortTransport(port2));
  const proxy = createRelationalPgliteProxy(router);
  const db = relationalKysely<Schema>(proxy);
  cleanup.push(() => {
    router.detach();
    disconnect();
    port1.close();
    port2.close();
  });
  return {
    db,
    router,
    proxy,
    disconnect,
    rows: () => db.selectFrom("items").selectAll().orderBy("id").execute(),
  };
}

beforeEach(async () => {
  pg = await PGlite.create();
  database = new Kysely({ dialect: new HardenedPGliteDialect(pg) });
  await sql`create table items(id integer primary key)`.execute(database);
  host = new ReactorHost({
    client: {} as IReactorClient,
    getRelationalDb: () => Promise.resolve(database),
  });
});
afterEach(async () => {
  vi.useRealTimers();
  for (const close of cleanup.splice(0)) close();
  await database.destroy();
  await pg.close();
});

describe("SharedWorker relational transactions", () => {
  it("queues the same port's base queries and another tab's accepted write behind one lease", async () => {
    const a = connect(),
      b = connect();
    const tx = await a.db.startTransaction().execute();
    await tx.insertInto("items").values({ id: 1 }).execute();
    expect(await tx.selectFrom("items").selectAll().execute()).toEqual([
      { id: 1 },
    ]);
    const same = a.rows();
    const read = b.rows();
    const write = b.db.insertInto("items").values({ id: 2 }).execute();
    await new Promise((resolve) => setTimeout(resolve, 25));
    await tx.rollback().execute();
    expect(await same).not.toContainEqual({ id: 1 });
    expect(await read).not.toContainEqual({ id: 1 });
    await write;
    expect(await a.rows()).toEqual([{ id: 2 }]);
  });
  it("preserves successful transactions and rejects a caught SQL failure at commit", async () => {
    const a = connect();
    await a.db.transaction().execute(async (tx) => {
      await tx.insertInto("items").values({ id: 1 }).execute();
    });
    await expect(
      a.db.transaction().execute(async (tx) => {
        await tx.insertInto("items").values({ id: 2 }).execute();
        await sql`select 1/0`.execute(tx).catch(() => undefined);
      }),
    ).rejects.toThrow(/aborted transaction/);
    expect(await a.rows()).toEqual([{ id: 1 }]);
  });
  it("does not leave a connection reserved on failed BEGIN, a deferred COMMIT error or rollback", async () => {
    const a = connect();
    await expect(
      a.db.startTransaction().setIsolationLevel("snapshot").execute(),
    ).rejects.toThrow(/snapshot/i);
    await sql`create table deferred_items (n int unique deferrable initially deferred)`.execute(
      a.db,
    );
    await expect(
      a.db.transaction().execute(async (tx) => {
        await sql`insert into deferred_items values(1),(1)`.execute(tx);
      }),
    ).rejects.toThrow(/unique/);
    await expect(
      a.db.transaction().execute(async (tx) => {
        await tx.insertInto("items").values({ id: 3 }).execute();
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    expect(await a.rows()).toEqual([]);
    expect(
      (await sql`select * from deferred_items`.execute(a.db)).rows,
    ).toEqual([]);
  });
  it("rolls back on router detach and host disposal without touching other tabs", async () => {
    const b = connect();
    for (const mode of ["router", "host"]) {
      const a = connect();
      const tx = await a.db.startTransaction().execute();
      await tx.insertInto("items").values({ id: 4 }).execute();
      if (mode === "router") a.router.detach();
      else a.disconnect();
      expect(await b.rows()).toEqual([]);
    }
  });
  it("expires an abandoned lease and refuses a late query or commit", async () => {
    const a = connect(),
      b = connect();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const tx = await a.db.startTransaction().execute();
    await tx.insertInto("items").values({ id: 5 }).execute();
    await vi.advanceTimersByTimeAsync(RELATIONAL_LEASE_MS + 1);
    vi.useRealTimers();
    expect(await b.rows()).toEqual([]);
    await expect(tx.selectFrom("items").selectAll().execute()).rejects.toThrow(
      /expired/,
    );
    await expect(tx.commit().execute()).rejects.toThrow(/expired/);
    expect(await a.rows()).toEqual([]);
  });
  it("returns affected rows both inside a transaction and on the ordinary connection", async () => {
    const { db } = connect();
    const insert = await db
      .insertInto("items")
      .values([{ id: 1 }, { id: 2 }])
      .executeTakeFirstOrThrow();
    expect(insert.numInsertedOrUpdatedRows).toBe(2n);
    await db.transaction().execute(async (tx) => {
      const update = await tx
        .updateTable("items")
        .set({ id: 3 })
        .where("id", "=", 2)
        .executeTakeFirstOrThrow();
      expect(update.numUpdatedRows).toBe(1n);
      const remove = await tx.deleteFrom("items").executeTakeFirstOrThrow();
      expect(remove.numDeletedRows).toBe(2n);
    });
  });
  it("reuses a single acquired connection after commit and rollback", async () => {
    const { db } = connect();
    await db.connection().execute(async (single) => {
      await single.transaction().execute(async (tx) => {
        await tx.insertInto("items").values({ id: 1 }).execute();
      });
      await expect(
        single.transaction().execute(async (tx) => {
          await tx.insertInto("items").values({ id: 2 }).execute();
          throw new Error("stop here");
        }),
      ).rejects.toThrow("stop here");
      expect(await single.selectFrom("items").selectAll().execute()).toEqual([
        { id: 1 },
      ]);
    });
  });
  it("enforces a read-only lease and accepts normal statements after a refused command", async () => {
    const a = connect();
    await expect(
      a.db
        .transaction()
        .setAccessMode("read only")
        .execute(async (tx) => {
          await tx.insertInto("items").values({ id: 8 }).execute();
        }),
    ).rejects.toThrow(/read-only/);
    for (const command of [
      "BEGIN",
      "START TRANSACTION",
      "; /* saved */ END",
      "PREPARE TRANSACTION 'x'",
      "ROLLBACK",
      "ABORT",
      "COMMIT",
    ]) {
      await expect(a.proxy.query(command)).rejects.toThrow(
        /transaction control/,
      );
    }
    expect((await a.proxy.query("/* normal */ select 1 as n")).rows).toEqual([
      { n: 1 },
    ]);
    expect(await a.rows()).toEqual([]);
  });
  it("releases a queued transaction on disconnect without affecting the active writer", async () => {
    const a = connect(),
      b = connect();
    const tx = await a.db.startTransaction().execute();
    await tx.insertInto("items").values({ id: 11 }).execute();
    const waiting = b.db
      .transaction()
      .execute(() => Promise.reject(new Error("unexpected grant")));
    const refused = expect(waiting).rejects.toThrow(/disconnect/);
    await new Promise((resolve) => setTimeout(resolve, 30));
    b.router.detach();
    await refused;
    await tx.commit().execute();
    expect(await a.rows()).toEqual([{ id: 11 }]);
  });
  it("never starts a write whose response deadline elapsed in the database queue", async () => {
    const tab = connect();
    await database.connection().execute(async () => {
      const write = tab.router.request(
        (id) => ({
          k: "db-op",
          id,
          method: "query",
          args: ["insert into items values (37)", []],
        }),
        { timeoutMs: 125 },
      );
      await expect(write).rejects.toThrow(/did not respond/);
    });
    expect(await tab.rows()).toEqual([]);
  });

  it("discards admitted writes that were waiting when the tab suspended", async () => {
    const tab = connect();
    const paused = Promise.withResolvers<void>();
    tab.router.on("pong", () => paused.resolve());
    const result = await database.connection().execute(async () => {
      const write = tab.proxy.query("insert into items values (9)");
      const outcome = write.then(
        () => "written",
        () => "cancelled",
      );
      tab.router.post({ k: "suspend" });
      tab.router.post({ k: "resume" });
      tab.router.post({ k: "ping", id: "awake" });
      await paused.promise;
      return { outcome };
    });
    expect(await result.outcome).toBe("cancelled");
    expect(await tab.rows()).toEqual([]);
    await tab.proxy.query("insert into items values (10)");
    expect(await tab.rows()).toEqual([{ id: 10 }]);
  });

  it("checks the deadline even before a delayed timer fires", async () => {
    const a = connect();
    const tx = await a.db.startTransaction().execute();
    await tx.insertInto("items").values({ id: 7 }).execute();
    const clock = vi
      .spyOn(performance, "now")
      .mockReturnValue(performance.now() + RELATIONAL_LEASE_MS + 1);
    try {
      await expect(tx.commit().execute()).rejects.toThrow(/expired/);
    } finally {
      clock.mockRestore();
    }
    expect(await a.rows()).toEqual([]);
  });

  it("prevents an unleased BEGIN and ties a lease to its port", async () => {
    const a = connect(),
      b = connect();
    await expect(
      a.proxy.query("/* nested /* comment */ */ -- a\n BEGIN"),
    ).rejects.toThrow(/transaction control/);
    const call = (router: MessageRouter, method: string, args: unknown[]) =>
      router.request((id) => ({ k: "db-op", id, method, args }));
    await call(a.router, "begin", ["id", {}]);
    try {
      await expect(call(b.router, "commit", ["id"])).rejects.toThrow(/ended/);
      await expect(
        call(b.router, "query", ["select 1", [], "id"]),
      ).rejects.toThrow(/ended/);
      await expect(call(a.router, "begin", ["id", {}])).rejects.toThrow(
        /Invalid/,
      );
    } finally {
      await call(a.router, "rollback", ["id"]);
    }
    expect(await a.rows()).toEqual([]);
  });
});
