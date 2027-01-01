import { PGlite } from "@electric-sql/pglite";
import {
  HardenedPGliteDialect,
  type IReactorClient,
} from "@powerhousedao/reactor";
import { MessageRouter, createPortTransport } from "@powerhousedao/reactor/rpc";
import { Kysely, sql } from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import { relationalKysely } from "../../src/relational/utils/relational-dialect.js";
import { createRelationalPgliteProxy } from "../../src/rpc/relational-db-proxy.js";
import { ReactorHost } from "../../src/rpc/reactor-host.js";
import { SUSPEND_MS, trackWorkerTab } from "../../src/rpc/tab-transport.js";

const cleanup: Array<() => void> = [];
function tab(host: ReactorHost) {
  const { port1, port2 } = new MessageChannel();
  const stop = host.connectPort(port1);
  const router = new MessageRouter();
  router.attach(createPortTransport(port2));
  cleanup.push(() => {
    stop();
    router.detach();
    port1.close();
    port2.close();
  });
  return router;
}
afterEach(() => {
  vi.useRealTimers();
  for (const close of cleanup.splice(0)) close();
});

function harness() {
  const documentOff = vi.fn();
  const indexOff = vi.fn();
  const liveOff = vi.fn<() => void>();
  let invalidate = () => {};
  const emitters: ((rows: unknown) => void)[] = [];
  const client = {
    subscribe: () => documentOff,
    read: {
      inspectIndexes: vi.fn(),
      queryIndex: vi.fn(),
      explainIndex: vi.fn(),
      subscribeIndex: (
        _handle: unknown,
        _options: unknown,
        handlers: { invalidate: () => void },
      ) => {
        invalidate = handlers.invalidate;
        return Promise.resolve({
          unsubscribe: indexOff,
          page: { results: [], coverage: "complete", partial: false },
        });
      },
    },
  } as unknown as IReactorClient;
  const host = new ReactorHost({
    client,
    onLiveQuery: (_text, _values, emit) => {
      emitters.push(emit);
      emit(emitters.length);
      return Promise.resolve(() => liveOff());
    },
  });
  const a = tab(host);
  const b = tab(host);
  const updates: unknown[] = [];
  a.on("event-live", (msg) => updates.push(msg.results));
  a.on("index-event", () => updates.push("invalidated"));
  const watch = async () => {
    a.post({ k: "sub", id: "sub", search: {} });
    a.post({ k: "sub-live", id: "live", sql: "select 1", params: [] });
    await a.request((id) => ({
      k: "req",
      id,
      method: "index.subscribe",
      args: [{}, {}, undefined, "index-1"],
    }));
    await vi.waitFor(() => expect(updates).toEqual([1]));
  };
  return {
    a,
    b,
    host,
    updates,
    watch,
    documentOff,
    indexOff,
    liveOff,
    emitters,
    invalidate: () => invalidate(),
  };
}

describe("SharedWorker tab lifetime", () => {
  it("announces a worker lifetime only while the owner holds the port lock", async () => {
    const { host } = harness();
    const { port1, port2 } = new MessageChannel();
    const stop = host.connectPort(port1);
    const transport = createPortTransport(port2);
    const lost = vi.fn();
    const ready = Promise.withResolvers<void>();
    const off = transport.onMessage((message) => {
      if (message.k === "pong" && message.watchWorker) ready.resolve();
    });
    const release = trackWorkerTab(transport, lost);
    cleanup.push(
      release,
      off,
      stop,
      () => port1.close(),
      () => port2.close(),
    );
    await ready.promise;
    expect(lost).not.toHaveBeenCalled();
    stop();
    await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce());
  });

  it("drains a vanished renderer when the browser releases its lock without a disconnect", async () => {
    const s = harness();
    const observed = Promise.withResolvers<void>();
    s.a.on("pong", () => observed.resolve());
    const release = trackWorkerTab(s.a);
    cleanup.push(release);
    await observed.promise;
    await s.watch();
    expect(s.host.connectionCount).toBe(2);
    release();
    await vi.waitFor(() => expect(s.host.connectionCount).toBe(1));
    for (const off of [s.documentOff, s.indexOff, s.liveOff])
      expect(off).toHaveBeenCalledOnce();
  });

  it("drains idle document, index and live subscriptions only on the departing port", async () => {
    const s = harness();
    await s.watch();
    s.a.post({ k: "disconnect" });
    await vi.waitFor(() => expect(s.host.connectionCount).toBe(1));
    for (const close of [s.documentOff, s.indexOff, s.liveOff])
      expect(close).toHaveBeenCalledOnce();
    expect(
      await s.b.request((id) => ({ k: "admin", id, method: "info" })),
    ).toMatchObject({ connectedClients: 1 });
  });
  it("discards a closing tab's uncommitted insert while another tab waits", async () => {
    const pg = await PGlite.create();
    const database = new Kysely({ dialect: new HardenedPGliteDialect(pg) });
    const host = new ReactorHost({
      client: {} as IReactorClient,
      getRelationalDb: () => Promise.resolve(database),
    });
    try {
      const closing = tab(host);
      const first = relationalKysely(createRelationalPgliteProxy(closing));
      const second = relationalKysely(createRelationalPgliteProxy(tab(host)));
      await sql`create table jobs (id int)`.execute(first);
      const tx = await first.startTransaction().execute();
      await sql`insert into jobs values (1)`.execute(tx);
      const queued = sql`select * from jobs`.execute(second);
      closing.post({ k: "disconnect" });
      expect((await queued).rows).toEqual([]);
      expect(host.connectionCount).toBe(1);
    } finally {
      await database.destroy();
      await pg.close();
    }
  });
  it("restores a cached page's SQL watch and one invalidation, without old callbacks", async () => {
    const s = harness();
    await s.watch();
    s.a.post({ k: "suspend" });
    await vi.waitFor(() => expect(s.liveOff).toHaveBeenCalledOnce());
    expect(s.host.connectionCount).toBe(1);
    s.emitters[0]("old");
    s.invalidate();
    expect(s.updates).toEqual([1]);
    s.a.post({ k: "resume" });
    await vi.waitFor(() => expect(s.updates).toEqual([1, "invalidated", 2]));
    expect(s.host.connectionCount).toBe(2);
    s.emitters[0]("old");
    s.emitters[1]("fresh");
    await vi.waitFor(() =>
      expect(s.updates).toEqual([1, "invalidated", 2, "fresh"]),
    );
    s.a.post({ k: "disconnect" });
    await vi.waitFor(() => expect(s.liveOff).toHaveBeenCalledTimes(2));
    expect(s.indexOff).toHaveBeenCalledOnce();
  });
  it("bounds retention of a cached page that never returns", async () => {
    const s = harness();
    await s.watch();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    s.a.post({ k: "suspend" });
    await vi.waitFor(() => expect(s.liveOff).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(SUSPEND_MS + 1);
    vi.useRealTimers();
    expect(s.documentOff).toHaveBeenCalledOnce();
    expect(s.indexOff).toHaveBeenCalledOnce();
    expect(s.host.connectionCount).toBe(1);
  });
});
