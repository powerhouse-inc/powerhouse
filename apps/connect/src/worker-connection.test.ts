import {
  MessageRouter,
  RPC_DEFAULT_TIMEOUT_MS,
  type IRpcTransport,
  type RpcMessage,
} from "@powerhousedao/reactor-browser/rpc";
import { afterEach, expect, it, vi } from "vitest";
import {
  watchWorkerConnection,
  watchWorkerOwner,
} from "./worker-connection.js";
import {
  getWorkerConnectionStatus,
  setWorkerConnectionStatus,
} from "./connection-state.js";

function tab() {
  vi.useFakeTimers();
  const receive = new Set<(message: RpcMessage) => void>();
  const requests: string[] = [];
  const clocks: string[] = [];
  const submitted: string[] = [];
  const lifecycle: string[] = [];
  const transport: IRpcTransport = {
    post(message) {
      if (message.k === "ping") {
        requests.push(message.id);
        if (message.databaseClock) clocks.push(message.id);
      }
      if (message.k === "db-op") submitted.push(message.id);
      if (message.k === "suspend" || message.k === "resume")
        lifecycle.push(message.k);
    },
    onMessage(handler) {
      receive.add(handler);
      return () => receive.delete(handler);
    },
    close() {
      receive.clear();
    },
  };
  const router = new MessageRouter();
  router.attach(transport);
  const connection = watchWorkerConnection(router, transport);
  const deliver = (message: RpcMessage) => {
    for (const reply of receive) reply(message);
  };
  return {
    router,
    connection,
    requests,
    submitted,
    lifecycle,
    transport,
    acknowledgeClock: () => {
      const id = clocks.at(-1);
      if (!id) throw new Error("Missing clock request");
      deliver({
        k: "pong",
        id,
        workerTimeMs: 5000,
        ownerId: "test",
        bootedAtMs: 1,
      });
    },
    deliver,
    pong: (id: string) =>
      deliver({ k: "pong", id, ownerId: "test", bootedAtMs: 1 }),
  };
}
afterEach(() => {
  vi.useRealTimers();
  setWorkerConnectionStatus("connected");
});

it("keeps the active tab connected on RPC replies and still detects a silent owner", () => {
  const { router, connection, requests, deliver, pong } = tab();
  const disconnected = vi.fn();
  router.onDisconnect(disconnected);
  vi.advanceTimersByTime(5400);
  deliver({ k: "res", id: "r1", value: 1 });
  vi.advanceTimersByTime(5400);
  deliver({
    k: "err",
    id: "r2",
    error: { name: "Error", message: "Not found" },
  });
  expect(disconnected).not.toHaveBeenCalled();
  expect(router.connected).toBe(true);
  vi.advanceTimersByTime(RPC_DEFAULT_TIMEOUT_MS + 2400);
  expect(router.connected).toBe(false);
  expect(getWorkerConnectionStatus()).toBe("lost");
  expect(disconnected).toHaveBeenCalledTimes(1);
  deliver({ k: "res", id: "r3", value: 1 });
  pong(requests[0]);
  expect(router.connected).toBe(false);
  pong(requests.at(-1)!);
  expect(router.connected).toBe(true);
  expect(getWorkerConnectionStatus()).toBe("connected");
  connection.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

it("ignores old pongs and cancels timers when a tab enters the page cache", () => {
  const { router, connection, requests, pong } = tab();
  vi.advanceTimersByTime(2100);
  connection.pause();
  vi.advanceTimersByTime(60000);
  expect(router.connected).toBe(true);
  expect(requests).toHaveLength(1);
  connection.resume();
  expect(requests).toHaveLength(2);
  vi.advanceTimersByTime(3100);
  pong(requests[0]);
  vi.advanceTimersByTime(RPC_DEFAULT_TIMEOUT_MS);
  expect(router.connected).toBe(false);
  connection.dispose();
  pong(requests.at(-1)!);
  expect(router.connected).toBe(false);
});

it("preserves the load failure after a heartbeat deadline", () => {
  const { connection } = tab();
  setWorkerConnectionStatus("failed");
  vi.advanceTimersByTime(RPC_DEFAULT_TIMEOUT_MS + 3000);
  expect(getWorkerConnectionStatus()).toBe("failed");
  connection.dispose();
});

it("drops cold SQL on page-cache entry and takes a new clock sample on resume", async () => {
  const {
    router,
    connection,
    requests,
    submitted,
    lifecycle,
    acknowledgeClock,
    deliver,
  } = tab();
  const write = () =>
    router.request(
      (id) => ({
        k: "db-op",
        id,
        method: "query",
        args: ["insert into items values (1)", []],
      }),
      { timeoutMs: RPC_DEFAULT_TIMEOUT_MS },
    );
  const before = write();
  const rejected = expect(before).rejects.toThrow(/disconnected/);
  connection.pause();
  acknowledgeClock();
  const premature = submitted.slice();
  for (const id of premature) deliver({ k: "res", id, value: [] });
  await rejected;
  expect(premature).toEqual([]);
  connection.resume();
  expect(lifecycle).toEqual(["suspend", "resume"]);
  const after = write();
  expect(requests).toHaveLength(3);
  expect(submitted).toEqual([]);
  acknowledgeClock();
  expect(submitted).toHaveLength(1);
  deliver({ k: "res", id: submitted[0], value: [] });
  await expect(after).resolves.toEqual([]);
  connection.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps a queued write alive while the worker runs synchronous SQL", async () => {
  const { router, connection, deliver, acknowledgeClock, submitted } = tab();
  const disconnected = vi.fn();
  router.onDisconnect(disconnected);
  let requestId = "";
  const writing = router.request(
    (id) => {
      requestId = id;
      return {
        k: "db-op",
        id,
        method: "query",
        args: ["insert into items values (1)", []],
      };
    },
    {
      timeoutMs: RPC_DEFAULT_TIMEOUT_MS,
      setup: (id) =>
        router.rejectOnDisconnect(id, { name: "Error", message: "lost" }),
    },
  );
  expect(submitted).toEqual([]);
  acknowledgeClock();
  expect(submitted).toEqual([requestId]);
  vi.advanceTimersByTime(12000);
  deliver({ k: "res", id: requestId, value: 1 });
  await expect(writing).resolves.toBe(1);
  expect(disconnected).not.toHaveBeenCalled();
  connection.dispose();
});
it("accepts delayed, ordered pongs and a fresh pong after a silent interval", () => {
  const { router, connection, pong, requests } = tab();
  const disconnected = vi.fn();
  router.onDisconnect(disconnected);
  vi.advanceTimersByTime(5500);
  for (let i = 0; i < 20; i++) {
    pong(requests[i]);
    vi.advanceTimersByTime(2000);
  }
  expect(disconnected).not.toHaveBeenCalled();
  vi.advanceTimersByTime(RPC_DEFAULT_TIMEOUT_MS + 4500);
  expect(router.connected).toBe(false);
  const late = requests.at(-1)!;
  vi.advanceTimersByTime(3500);
  pong(late);
  expect(router.connected).toBe(true);
  connection.dispose();
});

it("keeps a closed worker disconnected across a page restore", () => {
  const { router, connection, requests } = tab();
  const disconnected = vi.fn();
  router.onDisconnect(disconnected);
  connection.pause();
  connection.disconnected();
  connection.disconnected();
  connection.resume();
  vi.advanceTimersByTime(RPC_DEFAULT_TIMEOUT_MS);
  expect(requests).toHaveLength(0);
  expect(disconnected).toHaveBeenCalledTimes(1);
  expect(getWorkerConnectionStatus()).toBe("lost");
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps the result of an admitted statement during silence and rejects on a closed port", async () => {
  const { router, connection, deliver, acknowledgeClock, submitted } = tab();
  vi.advanceTimersByTime(22_000);
  let id = "";
  const query = () =>
    router.request(
      (request) => {
        id = request;
        return { k: "db-op", id, method: "query", args: ["select 1", []] };
      },
      {
        timeoutMs: RPC_DEFAULT_TIMEOUT_MS,
        setup: (request) =>
          router.rejectOnDisconnect(
            request,
            { name: "Error", message: "closed" },
            "closed",
          ),
      },
    );
  const first = query();
  const reply = id;
  const last = query();
  acknowledgeClock();
  expect(submitted).toEqual([reply, id]);
  vi.advanceTimersByTime(11_000);
  expect(router.connected).toBe(false);
  deliver({ k: "res", id: reply, value: 1 });
  await expect(first).resolves.toBe(1);
  connection.disconnected();
  await expect(last).rejects.toThrow("closed");
  expect(vi.getTimerCount()).toBe(0);
});

it("recognizes a replacement on the same port even after the owner lock was lost", () => {
  const { transport, connection, deliver } = tab();
  const replaced = vi.fn();
  const detach = watchWorkerOwner(transport, replaced);
  deliver({ k: "worker-open", ownerId: "original" });
  deliver({ k: "pong", id: "ping", ownerId: "original", bootedAtMs: 1 });
  expect(replaced).not.toHaveBeenCalled();
  connection.disconnected();
  deliver({ k: "worker-open", ownerId: "replacement" });
  deliver({ k: "pong", id: "ping", ownerId: "replacement", bootedAtMs: 2 });
  expect(replaced).toHaveBeenCalledOnce();
  detach();
  expect(vi.getTimerCount()).toBe(0);
});

it("observes old owners through ordinary pongs and stops on intentional disposal", () => {
  const { transport, connection, deliver } = tab();
  const replaced = vi.fn();
  const detach = watchWorkerOwner(transport, replaced);
  deliver({ k: "pong", id: "ping", ownerId: "legacy", bootedAtMs: 1 });
  deliver({ k: "worker-open", ownerId: "replacement" });
  expect(replaced).toHaveBeenCalledOnce();
  detach();
  const deliberate = watchWorkerOwner(transport, replaced);
  deliver({ k: "worker-open", ownerId: "third" });
  deliberate();
  deliver({ k: "worker-open", ownerId: "fourth" });
  expect(replaced).toHaveBeenCalledOnce();
  connection.dispose();
});
