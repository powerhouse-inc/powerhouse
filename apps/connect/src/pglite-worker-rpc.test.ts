// @vitest-environment happy-dom
import { PGlite } from "@electric-sql/pglite";
import { locks } from "node:worker_threads";
import { setPGliteDB, useRelationalDb } from "@powerhousedao/reactor-browser";
import {
  createPortTransport,
  createRelationalPgliteProxy,
  createWorkerAdminClient,
  MessageRouter,
  RPC_PROTOCOL_VERSION,
} from "@powerhousedao/reactor-browser/rpc";
import type * as RenownCrypto from "@renown/sdk/crypto";
import { renderHook } from "@testing-library/react";
import { sql } from "kysely";
import { expect, it, vi } from "vitest";
import { createStoreLocks, storeLockName } from "./utils/store-lock.js";

vi.mock("@renown/sdk/crypto", async (importOriginal) => {
  const crypto = await importOriginal<typeof RenownCrypto>();
  return {
    ...crypto,
    BrowserKeyStorage: {
      create: () => Promise.resolve(new crypto.MemoryKeyStorage()),
    },
  };
});

async function waitingForStore(namespace: string) {
  await vi.waitFor(
    async () => {
      const { pending } = await locks.query();
      expect(
        pending.some((lock) => lock.name === storeLockName(namespace)),
      ).toBe(true);
    },
    { timeout: 10_000 },
  );
}

it("waits for the worker's exclusive stores and reads through SQL and live RPC from a mounted hook", async () => {
  vi.spyOn(navigator, "locks", "get").mockReturnValue(locks);
  const namespace = crypto.randomUUID();
  const relationalNamespace = crypto.randomUUID();
  const previous = createStoreLocks();
  await previous.acquire(namespace);
  await previous.acquire(relationalNamespace);
  const worker = new EventTarget() as EventTarget & {
    onconnect(event: { ports: MessagePort[] }): void;
  };
  vi.stubGlobal("self", worker);
  const { port1, port2 } = new MessageChannel();
  const router = new MessageRouter();
  try {
    await import("./reactor.worker.js");
    worker.onconnect({ ports: [port1] });
    router.attach(createPortTransport(port2));
    const boot = router.request((id) => ({
      k: "hello",
      id,
      version: {
        appBuildId: "test",
        rpcProtocolVersion: RPC_PROTOCOL_VERSION,
        models: [],
      },
      construct: {
        namespace,
        relationalNamespace,
        cdnUrl: "",
        packageSpecs: [],
        storeInMemory: true,
      },
    }));
    await waitingForStore(namespace);
    previous.release(namespace);
    await boot;
    setPGliteDB({
      db: createRelationalPgliteProxy(router),
      isLoading: false,
      error: null,
    });
    const { result, unmount } = renderHook(() =>
      useRelationalDb<{ items: { id: number } }>(),
    );
    const db = result.current.db;
    if (!db) throw new Error("Missing worker relational database");
    const queries = vi.spyOn(PGlite.prototype, "query");
    const opened = sql`create table items (id int primary key)`.execute(db);
    await waitingForStore(relationalNamespace);
    previous.release(relationalNamespace);
    await opened;
    const create = queries.mock.calls.findIndex(([text]) =>
      text.startsWith("create table items"),
    );
    const session = queries.mock.contexts[create];
    if (!(session instanceof PGlite) || !session.fs) {
      throw new Error("Missing worker relational filesystem");
    }
    const sync = vi.spyOn(session.fs, "syncToFs");
    await db.insertInto("items").values({ id: 7 }).execute();
    expect(sync).toHaveBeenCalledWith(false);
    expect(
      await db.selectFrom("items").selectAll().where("id", "=", 7).execute(),
    ).toEqual([{ id: 7 }]);
    const events: unknown[] = [];
    const live = await db.live.query(
      "select id from items order by id",
      [],
      (r) => events.push(r.rows),
    );
    expect(events).toEqual([[{ id: 7 }]]);
    await db.insertInto("items").values({ id: 8 }).execute();
    await vi.waitFor(
      () => expect(events.at(-1)).toEqual([{ id: 7 }, { id: 8 }]),
      { timeout: 5_000 },
    );
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const retired = new Error("live session retired during unsubscribe");
    vi.spyOn(PGlite.prototype, "transaction").mockRejectedValueOnce(retired);
    await live.unsubscribe();
    await vi.waitFor(() =>
      expect(warning).toHaveBeenCalledWith(
        "PGlite live query unsubscribe failed",
        retired,
      ),
    );
    warning.mockRestore();
    unmount();
    await createWorkerAdminClient(router).restart();
    await vi.waitFor(
      async () => {
        const { held } = await locks.query();
        expect(
          held.some(
            (lock) =>
              lock.name === storeLockName(namespace) ||
              lock.name === storeLockName(relationalNamespace),
          ),
        ).toBe(false);
      },
      { timeout: 10_000 },
    );
  } finally {
    previous.release(namespace);
    previous.release(relationalNamespace);
    router.detach();
    port1.close();
    port2.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
}, 45_000);
