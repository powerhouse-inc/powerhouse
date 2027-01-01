// @vitest-environment happy-dom
import { setPGliteDB, useRelationalDb } from "@powerhousedao/reactor-browser";
import { relationalKysely } from "@powerhousedao/reactor-browser/relational";
import {
  createReactorClientProxy,
  MessageRouter,
} from "@powerhousedao/reactor-browser/rpc";
import {
  MemoryKeyStorage,
  RenownBuilder,
  RenownCryptoBuilder,
} from "@renown/sdk/node";
import { cleanup, renderHook } from "@testing-library/react";
import { sql, type Kysely } from "kysely";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "./pglite.db.js";
import { createProcessorHostModule } from "./store/processor-host-module.js";
import { loadPgLive, queuedLive } from "./utils/pglite-live.js";
import { loadPGliteModule } from "./utils/pglite-major.js";
import * as budget from "./utils/poisoned-store-budget.js";
import { createBrowserReactor } from "./utils/reactor.js";

vi.mock("./utils/storage-namespace.js", () => ({
  REACTOR_STORE_IN_MEMORY: true,
  REACTOR_PGLITE_NAME: "test-reactor",
  RELATIONAL_PGLITE_NAME: "test-relational",
  REACTOR_IDB_NAME: "/pglite/test-reactor",
  RELATIONAL_IDB_NAME: "/pglite/test-relational",
}));
vi.mock("./utils/poisoned-store-budget.js", { spy: true });

type Schema = { users: { id: number; name: string } };

async function processorHost() {
  const client = createReactorClientProxy(new MessageRouter());
  const host = await createProcessorHostModule(
    { client, read: client.read, write: client.write },
    [],
  );
  if (!host) throw new Error("Could not open Connect's processor stores");
  return host;
}

function mountedDb(onPoisoned?: (error: Error) => void) {
  const { result } = renderHook(() => useRelationalDb<Schema>({ onPoisoned }));
  const db = result.current.db;
  if (!db) throw new Error("Missing relational database");
  return db;
}

async function exerciseLiveQueue(relationalDb: Kysely<unknown>) {
  const db = mountedDb();
  await sql`create table scores (id int primary key)`.execute(db);
  const events: unknown[] = [];
  async function duringRollback<T>(start: () => Promise<T>) {
    const trx = await relationalDb.startTransaction().execute();
    await sql`insert into scores values (3)`.execute(trx);
    const pending = start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await trx.rollback().execute();
    return pending;
  }
  const live = await duringRollback(() =>
    db.live.query(
      "select id from scores where id > $1 order by id",
      [0],
      (result) => events.push(result.rows),
    ),
  );
  expect(live.initialResults.rows).toEqual([]);
  await relationalDb.transaction().execute(async (trx) => {
    await sql`insert into scores values (1)`.execute(trx);
  });
  await vi.waitFor(() => expect(events.at(-1)).toEqual([{ id: 1 }]), {
    timeout: 5_000,
  });
  await duringRollback(() => live.refresh());
  expect(events.at(-1)).toEqual([{ id: 1 }]);
  await duringRollback(() => live.unsubscribe());
  await sql`insert into scores values (2)`.execute(db);
  expect(
    (await sql`select id from scores order by id`.execute(db)).rows,
  ).toEqual([{ id: 1 }, { id: 2 }]);
  expect(events.flat()).toEqual([{ id: 1 }, { id: 1 }]);
}

afterEach(() => {
  cleanup();
  setPGliteDB({ db: null, isLoading: false, error: null });
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await (await getDb()).pgLite.close();
});

describe("Connect's in-tab relational store", () => {
  it("keeps a write pending until the filesystem has synced", async () => {
    const { pgLite, relationalDb } = await getDb();
    if (!pgLite.fs) throw new Error("Missing relational filesystem");
    const order: string[] = [];
    vi.spyOn(pgLite.fs, "syncToFs").mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      order.push("synced");
    });
    await sql`create table durable (value int)`.execute(relationalDb);
    order.push("acknowledged");
    expect(order).toEqual(["synced", "acknowledged"]);
  });

  it("lets simultaneous getDb callers and a mounted hook read the same table", async () => {
    const [first, second] = await Promise.all([getDb(), getDb()]);
    expect(first.pgLite.ready).toBe(true);
    expect(second.pgLite).toBe(first.pgLite);
    await sql`create table users (id int primary key, name text not null)`.execute(
      first.relationalDb,
    );
    await sql`insert into users values (1, 'Mel')`.execute(second.relationalDb);
    await processorHost();
    const db = mountedDb();
    await db.insertInto("users").values({ id: 2, name: "Sam" }).execute();
    await expect(
      db.transaction().execute(async (trx) => {
        await trx.insertInto("users").values({ id: 3, name: "Lee" }).execute();
        await sql`select 1 / 0`.execute(trx).catch(() => undefined);
      }),
    ).rejects.toThrow(/aborted transaction/);
    expect(
      await db.selectFrom("users").selectAll().orderBy("id").execute(),
    ).toEqual([
      { id: 1, name: "Mel" },
      { id: 2, name: "Sam" },
    ]);
  }, 30_000);

  it("keeps hook and analytics reads outside a processor's uncommitted transaction", async () => {
    const host = await processorHost();
    const db = mountedDb();
    let read: Promise<unknown> | undefined;
    let dimensions: Promise<unknown> | undefined;
    await expect(
      host.relationalDb.transaction().execute(async (trx) => {
        await sql`insert into "AnalyticsDimension" (dimension, path) values ('category', '/test/')`.execute(
          trx,
        );
        dimensions = host.analyticsStore.getDimensions();
        read = sql`select path from "AnalyticsDimension"`
          .execute(db)
          .then(({ rows }) => rows);
        await new Promise((resolve) => setTimeout(resolve, 0));
        throw new Error("roll back");
      }),
    ).rejects.toThrow("roll back");
    await expect(dimensions).resolves.toEqual([]);
    await expect(read).resolves.toEqual([]);
  });

  it("queues live setup, refresh and teardown without committing an open processor transaction", async () => {
    const { relationalDb } = await processorHost();
    await exerciseLiveQueue(relationalDb);
  });

  it("keeps the PG16 live listener on the same queue", async () => {
    const { PGlite } = await loadPGliteModule(16);
    const { live } = await loadPgLive(16);
    const pg = await PGlite.create({
      extensions: { live: queuedLive(live, relationalKysely) },
    });
    try {
      setPGliteDB({ db: pg, isLoading: false, error: null });
      await exerciseLiveQueue(relationalKysely(pg));
    } finally {
      await pg.close();
    }
  }, 30_000);

  it("notifies the mounted hook and requests one reload even across repeat getDb calls", async () => {
    const reload = vi
      .spyOn(window.location, "reload")
      .mockImplementation(() => undefined);
    const { pgLite, relationalDb } = await getDb();
    await processorHost();
    const onPoisoned = vi.fn();
    const db = mountedDb(onPoisoned);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(pgLite, "exec").mockRejectedValue(new Error("session failed"));
    await expect(sql`select 1 / 0`.execute(relationalDb)).rejects.toThrow();
    await expect(sql`select 1`.execute(db)).rejects.toThrow(/unrecoverable/);
    await getDb();
    expect(onPoisoned).toHaveBeenCalledOnce();
    expect(budget.reloadPageForPoisonedStore).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledOnce();
  });
});

it("sends unrecoverable failures of the tab's group-commit reactor to the page reload budget", async () => {
  const crypto = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();
  const renown = await new RenownBuilder("connect").withCrypto(crypto).build();
  const { reactorModule } = await createBrowserReactor([], [], renown, {});
  if (!reactorModule) throw new Error("Missing in-tab reactor");
  const { pg, database, reactor, groupCommitStorage } = reactorModule;
  vi.mocked(budget.reloadPageForPoisonedStore).mockImplementationOnce(
    () => undefined,
  );
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const failure = vi
    .spyOn(pg, "exec")
    .mockRejectedValue(new Error("session failed"));
  try {
    await expect(sql`select 1 / 0`.execute(database)).rejects.toThrow();
    await expect(sql`select 1`.execute(database)).rejects.toThrow(
      /unrecoverable/,
    );
    expect(budget.reloadPageForPoisonedStore).toHaveBeenCalledOnce();
  } finally {
    failure.mockRestore();
    await reactor.kill().completed;
    await groupCommitStorage?.close();
  }
}, 30_000);
