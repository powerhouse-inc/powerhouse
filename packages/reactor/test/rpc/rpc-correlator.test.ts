import { describe, expect, it, vi } from "vitest";
import type {
  ClientMessage,
  OwnerMessage,
  RpcMessage,
} from "../../src/rpc/protocol.js";
import { MessageRouter } from "../../src/rpc/message-router.js";
import { RpcCorrelator } from "../../src/rpc/rpc-correlator.js";
import type { IRpcTransport } from "../../src/rpc/transport.js";

function createFakeTransport() {
  const listeners = new Set<(m: RpcMessage) => void>();
  const posted: ClientMessage[] = [];
  const transport: IRpcTransport = {
    post: (m) => {
      posted.push(m as ClientMessage);
    },
    onMessage: (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    close: () => {},
  };
  const deliver = (m: OwnerMessage) => {
    for (const l of [...listeners]) l(m);
  };
  return { transport, posted, deliver };
}

// Wire a correlator to a transport the way the router does: post via the
// transport, route res/err into handleMessage.
function correlatorOn(transport: IRpcTransport, prefix = "r") {
  const correlator = new RpcCorrelator(transport, prefix);
  transport.onMessage((m) => correlator.handleMessage(m as OwnerMessage));
  return correlator;
}

function lastId(posted: ClientMessage[]): string {
  const m = posted.at(-1);
  if (!m || !("id" in m)) throw new Error("no id-bearing message posted");
  return m.id;
}

describe("RpcCorrelator", () => {
  it("spends the remaining timeout in worker time, even on the first queued calls", async () => {
    const { transport, posted, deliver } = createFakeTransport();
    const rpc = correlatorOn(transport);
    const now = vi.spyOn(performance, "now").mockReturnValue(12);
    try {
      const args = ["select 1"];
      const query = () =>
        rpc.request((id) => ({ k: "db-op", id, method: "query", args }), {
          timeoutMs: 230,
        });
      const one = query();
      now.mockReturnValue(27);
      args[0] = "select 2";
      const two = query();
      expect(posted).toEqual([
        { k: "ping", id: expect.any(String), databaseClock: true },
      ]);
      const id = lastId(posted);
      const clock = {
        k: "pong",
        id,
        workerTimeMs: 80001,
        ownerId: "a",
        bootedAtMs: 1,
      } as const;
      deliver({ ...clock, id: "other" });
      expect(posted).toHaveLength(1);
      now.mockReturnValue(42);
      deliver(clock);
      now.mockReturnValue(87);
      const three = query();
      expect(posted).toHaveLength(4);
      const messages = posted.slice(1);
      for (const [index, msg] of messages.entries()) {
        if (msg.k !== "db-op") throw new Error("Expected database call");
        expect(msg.expiresAtMs).toBe(80001 + [200, 215, 275][index]);
        expect(msg.args).toEqual([index === 0 ? "select 1" : "select 2"]);
        deliver({ k: "res", id: msg.id, value: index });
      }
      await expect(Promise.all([one, two, three])).resolves.toEqual([0, 1, 2]);
    } finally {
      now.mockRestore();
    }
  });

  it("does not send a timed-out write when a late clock reply finally arrives", async () => {
    vi.useFakeTimers();
    try {
      const { transport, posted, deliver } = createFakeTransport();
      const rpc = correlatorOn(transport);
      const query = () =>
        rpc.request(
          (id) => ({
            k: "db-op",
            id,
            method: "query",
            args: ["insert into x values(1)"],
          }),
          { timeoutMs: 50 },
        );
      const late = expect(query()).rejects.toThrow(/did not respond/);
      const old = lastId(posted);
      await vi.advanceTimersByTimeAsync(60);
      await late;
      const retry = query();
      const fresh = lastId(posted);
      const clock = {
        k: "pong",
        ownerId: "a",
        bootedAtMs: 1,
        workerTimeMs: 100,
      } as const;
      deliver({ ...clock, id: old });
      expect(posted.map((m) => m.k)).toEqual(["ping", "ping"]);
      deliver({ ...clock, id: fresh });
      expect(posted.map((m) => m.k)).toEqual(["ping", "ping", "db-op"]);
      deliver({ k: "res", id: lastId(posted), value: 1 });
      await expect(retry).resolves.toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not carry queued writes or an old owner's clock across a tab suspend or transport swap", async () => {
    const a = createFakeTransport(),
      b = createFakeTransport();
    const router = new MessageRouter();
    router.attach(a.transport);
    const pong = vi.fn();
    router.on("pong", pong);
    const query = () =>
      router.request((id) => ({ k: "db-op", id, method: "query", args: [] }), {
        timeoutMs: 3000,
      });
    const write = query();
    const old = lastId(a.posted);
    router.post({ k: "suspend" });
    await expect(write).rejects.toThrow(/disconnected/);
    router.post({ k: "resume" });
    const retry = query();
    const id = lastId(a.posted);
    const clock = {
      k: "pong",
      ownerId: "a",
      bootedAtMs: 1,
      workerTimeMs: 100,
    } as const;
    a.deliver({ ...clock, id: old });
    expect(a.posted.map((m) => m.k)).toEqual([
      "ping",
      "suspend",
      "resume",
      "ping",
    ]);
    a.deliver({ ...clock, id });
    a.deliver({ k: "res", id: lastId(a.posted), value: 1 });
    await expect(retry).resolves.toBe(1);
    expect(pong).not.toHaveBeenCalledWith(expect.objectContaining({ id }));
    router.attach(b.transport);
    const next = query();
    expect(b.posted[0].k).toBe("ping");
    b.deliver({
      k: "pong",
      id: lastId(b.posted),
      ownerId: "b",
      bootedAtMs: 10,
    });
    await expect(next).rejects.toThrow(/clock/i);
    expect(b.posted).toHaveLength(1);
    router.detach();
  });

  it("refines a slow sample only with a better heartbeat from the same owner", async () => {
    const { transport, posted, deliver } = createFakeTransport();
    const rpc = correlatorOn(transport);
    const now = vi.spyOn(performance, "now").mockReturnValue(20);
    const query = () =>
      rpc.request((id) => ({ k: "db-op", id, method: "query", args: [] }), {
        timeoutMs: 5000,
      });
    try {
      const first = query();
      now.mockReturnValue(920);
      const sample = {
        k: "pong",
        id: lastId(posted),
        ownerId: "owner",
        bootedAtMs: 1,
        workerTimeMs: 1030,
      } as const;
      deliver(sample);
      deliver({ k: "res", id: lastId(posted), value: 1 });
      await first;
      now.mockReturnValue(1020);
      deliver({ ...sample, id: "heartbeat", workerTimeMs: 2019 });
      deliver({ ...sample, id: "late", workerTimeMs: 1200 });
      deliver({
        ...sample,
        id: "other",
        ownerId: "other",
        workerTimeMs: 102000,
      });
      const next = query();
      const operation = posted.at(-1);
      deliver({ k: "res", id: lastId(posted), value: 2 });
      await next;
      expect(operation).toMatchObject({ k: "db-op", expiresAtMs: 7019 });
    } finally {
      now.mockRestore();
    }
  });

  it("resolves a request on res, applying a per-request transform", async () => {
    const { transport, posted, deliver } = createFakeTransport();
    const correlator = correlatorOn(transport);

    const promise = correlator.request(
      (id) => ({ k: "req", id, method: "get", args: [] }),
      { transform: (v) => ({ wrapped: v }) },
    );
    deliver({ k: "res", id: lastId(posted), value: 42 });

    expect(await promise).toEqual({ wrapped: 42 });
  });

  it("rejects a request on err", async () => {
    const { transport, posted, deliver } = createFakeTransport();
    const correlator = correlatorOn(transport);

    const promise = correlator.request((id) => ({
      k: "req",
      id,
      method: "get",
      args: [],
    }));
    deliver({
      k: "err",
      id: lastId(posted),
      error: { name: "Error", message: "boom" },
    });

    await expect(promise).rejects.toThrow("boom");
  });

  it("issues prefixed, incrementing ids", () => {
    const { transport } = createFakeTransport();
    const correlator = new RpcCorrelator(transport, "insp");
    expect(correlator.nextId()).toBe("insp1");
    expect(correlator.nextId()).toBe("insp2");
  });

  it("ignores a res/err for an id it did not issue", () => {
    const { transport } = createFakeTransport();
    const correlator = new RpcCorrelator(transport, "r");
    expect(() =>
      correlator.handleMessage({
        k: "err",
        id: "other9",
        error: { name: "E", message: "x" },
      }),
    ).not.toThrow();
  });

  it("times out only when timeoutMs is set (per request)", async () => {
    vi.useFakeTimers();
    try {
      const { transport } = createFakeTransport();
      const correlator = correlatorOn(transport, "s");

      const timed = correlator.request(
        (id) => ({ k: "sync-op", id, method: "list", args: [] }),
        { timeoutMs: 30000 },
      );
      const rejected = expect(timed).rejects.toThrow(
        /did not respond to sync-op "list"/,
      );
      vi.advanceTimersByTime(30000);
      await rejected;

      // No timeoutMs: stays pending past the same interval.
      let settled = false;
      void correlator
        .request((id) => ({ k: "req", id, method: "get", args: [] }))
        .finally(() => {
          settled = true;
        });
      vi.advanceTimersByTime(60000);
      await Promise.resolve();
      expect(settled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs the per-request cleanup on settle", async () => {
    const { transport, posted, deliver } = createFakeTransport();
    const correlator = correlatorOn(transport);

    const cleanup = vi.fn();
    const promise = correlator.request(
      (id) => ({ k: "req", id, method: "get", args: [] }),
      { setup: () => cleanup },
    );
    expect(cleanup).not.toHaveBeenCalled();
    deliver({ k: "res", id: lastId(posted), value: 1 });
    await promise;
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it.each(["post", "setup"])(
    "forgets an unsent request on %s failure",
    async (phase) => {
      vi.useFakeTimers();
      try {
        const { transport, deliver, posted } = createFakeTransport();
        const transform = vi.fn();
        const fail = () => {
          throw new Error("send failed");
        };
        const correlator = correlatorOn(
          phase === "post" ? { ...transport, post: fail } : transport,
        );
        const send = () =>
          correlator.request(
            (id) => ({ k: "req", id, method: "index.query", args: [] }),
            {
              timeoutMs: 30000,
              transform,
              setup: phase === "setup" ? fail : undefined,
            },
          );
        await expect(Promise.resolve().then(send)).rejects.toThrow(
          "send failed",
        );
        const id = phase === "post" ? "r1" : lastId(posted);
        deliver({ k: "res", id, value: 1 });
        expect(transform).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each(["transform", "cleanup"])(
    "rejects only the affected request on %s failure",
    async (phase) => {
      const { transport, posted, deliver } = createFakeTransport();
      const correlator = correlatorOn(transport);
      const fail = () => {
        throw new Error("receiver failed");
      };
      const request = correlator.request(
        (id) => ({ k: "req", id, method: "index.query", args: [] }),
        phase === "transform" ? { transform: fail } : { setup: () => fail },
      );
      deliver({ k: "res", id: lastId(posted), value: 1 });
      await expect(request).rejects.toThrow("receiver failed");
      const retry = correlator.request((id) => ({
        k: "req",
        id,
        method: "index.query",
        args: [],
      }));
      deliver({ k: "res", id: lastId(posted), value: 2 });
      await expect(retry).resolves.toBe(2);
    },
  );
});
