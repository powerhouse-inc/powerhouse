import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IQueue } from "../../../../src/queue/interfaces.js";
import { GqlRequestChannel } from "../../../../src/sync/channels/gql-req-channel.js";
import { IntervalPollTimer } from "../../../../src/sync/channels/interval-poll-timer.js";
import type {
  ConnectionStateSnapshot,
  JwtHandler,
} from "../../../../src/sync/types.js";
import {
  createMockCursorStorage,
  createMockLogger,
  createMockOperationIndex,
  createMockSyncOperation,
  createTestConfig,
} from "./test-helpers.js";

type Answer = "ok" | "unauthorized" | "forbidden" | "not-found" | "rejected";
type Kind = "touch" | "poll" | "push";

const DATA: Record<Kind, unknown> = {
  touch: { touchChannel: { success: true, ackOrdinal: 0 } },
  poll: {
    pollSyncEnvelopes: {
      envelopes: [],
      ackOrdinal: 0,
      deadLetters: [],
      hasMore: false,
    },
  },
  push: { pushSyncEnvelopes: true },
};

const graphqlError = (message: string) => ({
  ok: true,
  json: () => Promise.resolve({ errors: [{ message }] }),
});

function respond(kind: Kind, answer: Answer) {
  switch (answer) {
    case "ok":
      return { ok: true, json: () => Promise.resolve({ data: DATA[kind] }) };
    case "unauthorized":
      return { ok: false, status: 401, statusText: "Unauthorized" };
    case "forbidden":
      return graphqlError(
        "Forbidden: insufficient permissions to read this document",
      );
    case "not-found":
      return graphqlError("Channel not found: c");
    case "rejected":
      return graphqlError("Validation failed");
  }
}

/** A remote whose answer to each kind of request the test switches. */
class ScriptedRemote {
  readonly answers: Record<Kind, Answer> = {
    touch: "ok",
    poll: "ok",
    push: "ok",
  };
  readonly requests: { kind: Kind; authorization: string | undefined }[] = [];

  readonly fetch = (_url: string, init: RequestInit) => {
    const body = String(init.body);
    const kind: Kind = body.includes("mutation TouchChannel")
      ? "touch"
      : body.includes("mutation PushSyncEnvelopes")
        ? "push"
        : "poll";
    this.requests.push({
      kind,
      authorization: (init.headers as Record<string, string>).Authorization,
    });
    return Promise.resolve(respond(kind, this.answers[kind]));
  };

  count(kind: Kind): number {
    return this.requests.filter((request) => request.kind === kind).length;
  }
}

describe("GqlRequestChannel when the remote refuses the caller", () => {
  let remote: ScriptedRemote;
  let channel: GqlRequestChannel;

  const open = async (jwtHandler?: JwtHandler) => {
    const queue = { totalSize: () => Promise.resolve(0) } as unknown as IQueue;
    channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig({
        fetchFn: remote.fetch as unknown as typeof fetch,
        jwtHandler,
      }),
      createMockOperationIndex(),
      new IntervalPollTimer(queue, { intervalMs: 2000 }),
    );
    await channel.init();
    await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1);
    remote = new ScriptedRemote();
  });

  afterEach(async () => {
    await channel.shutdown();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(["unauthorized", "forbidden"] as const)(
    "recovers by itself from one %s poll",
    async (answer) => {
      await open();
      expect(channel.getConnectionState().state).toBe("connected");

      remote.answers.poll = answer;
      await vi.advanceTimersByTimeAsync(2000);
      expect(channel.getConnectionState()).toMatchObject({
        state: "error",
        requiresAuth: true,
        authRefusalCount: 1,
      });

      remote.answers.poll = "ok";
      await vi.advanceTimersByTimeAsync(1000);
      expect(channel.getConnectionState()).toMatchObject({
        state: "connected",
        requiresAuth: false,
        authRefusalCount: 0,
      });
    },
  );

  it("signs each retry afresh", async () => {
    let minted = 0;
    await open(() => Promise.resolve(`token-${++minted}`));
    remote.answers.poll = "unauthorized";
    await vi.advanceTimersByTimeAsync(2000 + 1000);

    const sent = remote.requests.map((request) => request.authorization);
    expect(new Set(sent).size).toBe(sent.length);
  });

  it("backs off while the refusals go on", async () => {
    await open();
    remote.answers.poll = "forbidden";
    await vi.advanceTimersByTimeAsync(2000);
    const before = remote.count("poll");

    await vi.advanceTimersByTimeAsync(60 * 60_000);

    // 1 s, 2 s, 4 s ... then every 5 minutes.
    expect(remote.count("poll") - before).toBeGreaterThan(9);
    expect(remote.count("poll") - before).toBeLessThan(25);
  });

  it("reports every refusal, so a listener can count them", async () => {
    await open();
    const seen: ConnectionStateSnapshot[] = [];
    channel.onConnectionStateChange((snapshot) => seen.push(snapshot));

    remote.answers.poll = "forbidden";
    await vi.advanceTimersByTimeAsync(2000 + 1000 + 2000);

    expect(seen.map((snapshot) => snapshot.authRefusalCount)).toEqual([
      1, 2, 3,
    ]);
  });

  it("polls at once on triggerPull", async () => {
    await open();
    remote.answers.poll = "forbidden";
    await vi.advanceTimersByTimeAsync(60 * 60_000);

    remote.answers.poll = "ok";
    channel.triggerPull();
    await vi.advanceTimersByTimeAsync(0);

    expect(channel.getConnectionState().state).toBe("connected");
  });

  it("keeps the refusal through a successful push", async () => {
    await open();
    remote.answers.poll = "forbidden";
    await vi.advanceTimersByTimeAsync(2000);

    channel.outbox.add(createMockSyncOperation("op-1", "remote-1", 1));
    await vi.advanceTimersByTimeAsync(500);

    expect(remote.count("push")).toBe(1);
    expect(channel.getConnectionState()).toMatchObject({
      state: "error",
      requiresAuth: true,
    });
  });

  it("does not count a refused push as a refusal to read", async () => {
    await open();
    remote.answers.push = "forbidden";
    channel.outbox.add(createMockSyncOperation("op-1", "remote-1", 1));
    await vi.advanceTimersByTimeAsync(500);

    expect(remote.count("push")).toBe(1);
    expect(channel.getConnectionState().authRefusalCount).toBe(0);
  });

  describe("when it refuses a push because it does not know the caller", () => {
    const edit = async (id = "op-1", documentId = "doc-1") => {
      channel.outbox.add(
        createMockSyncOperation(id, "remote-1", 1, documentId),
      );
      await vi.advanceTimersByTimeAsync(500);
    };

    it("keeps the change and sends it again with a fresh token", async () => {
      let minted = 0;
      await open(() => Promise.resolve(`token-${++minted}`));
      remote.answers.push = "unauthorized";
      await edit();

      expect(channel.deadLetter.items).toHaveLength(0);
      expect(channel.outbox.items.map((op) => op.id)).toEqual(["op-1"]);
      expect(channel.getConnectionState()).toMatchObject({
        state: "error",
        requiresAuth: true,
        authRefusalCount: 0,
        pushBlocked: true,
      });

      remote.answers.push = "ok";
      await vi.advanceTimersByTimeAsync(1000);

      const pushes = remote.requests.filter(({ kind }) => kind === "push");
      expect(pushes).toHaveLength(2);
      expect(pushes[0].authorization).not.toBe(pushes[1].authorization);
      expect(channel.getConnectionState()).toMatchObject({
        state: "connected",
        requiresAuth: false,
        pushBlocked: false,
      });
    });

    it("sends what was edited meanwhile along with it", async () => {
      await open(() => Promise.resolve("token"));
      remote.answers.push = "unauthorized";
      await edit("op-1");
      await edit("op-2", "doc-2");
      expect(remote.count("push")).toBe(1);

      remote.answers.push = "ok";
      await vi.advanceTimersByTimeAsync(1000);

      expect(remote.count("push")).toBe(2);
      expect(channel.deadLetter.items).toHaveLength(0);
    });

    it("backs off while the refusals go on", async () => {
      await open(() => Promise.resolve("token"));
      remote.answers.push = "unauthorized";
      await edit();
      await vi.advanceTimersByTimeAsync(60 * 60_000);

      expect(remote.count("push")).toBeGreaterThan(9);
      expect(remote.count("push")).toBeLessThan(25);
      expect(channel.outbox.items).toHaveLength(1);
    });

    it("keeps a change made while signed out, and sends it on triggerPull after the sign-in", async () => {
      let token: string | undefined;
      await open(() => Promise.resolve(token));
      remote.answers.push = "forbidden";
      await edit();
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(channel.deadLetter.items).toHaveLength(0);
      expect(channel.outbox.items).toHaveLength(1);

      token = "token";
      remote.answers.push = "ok";
      const before = remote.count("push");
      channel.triggerPull();
      await vi.advanceTimersByTimeAsync(0);

      expect(remote.count("push")).toBe(before + 1);
      expect(channel.getConnectionState().pushBlocked).toBe(false);

      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(remote.count("push")).toBe(before + 1);
    });

    it("does not send a push twice when triggerPull comes during one", async () => {
      await open(() => Promise.resolve("token"));
      remote.answers.push = "unauthorized";
      await edit();
      const before = remote.count("push");

      channel.triggerPull();
      channel.triggerPull();
      await vi.advanceTimersByTimeAsync(0);

      expect(remote.count("push")).toBe(before + 1);
    });
  });

  it("gives up a push the signed-in caller may not make", async () => {
    await open(() => Promise.resolve("token"));
    remote.answers.push = "forbidden";
    channel.outbox.add(createMockSyncOperation("op-1", "remote-1", 1));
    await vi.advanceTimersByTimeAsync(500);

    expect(channel.deadLetter.items.map((op) => op.id)).toEqual(["op-1"]);
    expect(channel.outbox.items).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(remote.count("push")).toBe(1);
  });

  it("gives up a forbidden push when it has no way to sign one", async () => {
    await open();
    remote.answers.push = "forbidden";
    channel.outbox.add(createMockSyncOperation("op-1", "remote-1", 1));
    await vi.advanceTimersByTimeAsync(500);

    expect(channel.deadLetter.items).toHaveLength(1);
  });

  it("still stops polling on a rejection that is not about the caller", async () => {
    await open();
    remote.answers.poll = "rejected";
    await vi.advanceTimersByTimeAsync(2000);
    const before = remote.count("poll");

    await vi.advanceTimersByTimeAsync(60 * 60_000);

    expect(remote.count("poll")).toBe(before);
    expect(channel.getConnectionState()).toMatchObject({
      state: "error",
      requiresAuth: false,
    });
  });

  describe("while re-registering a channel the remote lost", () => {
    beforeEach(async () => {
      await open();
      remote.answers.poll = "not-found";
      remote.answers.touch = "unauthorized";
      await vi.advanceTimersByTimeAsync(2000);
    });

    it("reports the refusal and goes on trying", async () => {
      expect(channel.getConnectionState()).toMatchObject({
        state: "error",
        requiresAuth: true,
        authRefusalCount: 1,
      });

      remote.answers.poll = "ok";
      remote.answers.touch = "ok";
      await vi.advanceTimersByTimeAsync(1000);

      expect(channel.getConnectionState()).toMatchObject({
        state: "connected",
        authRefusalCount: 0,
      });
    });

    it("tries at once on triggerPull", async () => {
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      remote.answers.poll = "ok";
      remote.answers.touch = "ok";

      channel.triggerPull();
      await vi.advanceTimersByTimeAsync(0);

      expect(channel.getConnectionState().state).toBe("connected");
    });

    it("stays disconnected when a refusal arrives after shutdown", async () => {
      channel.triggerPull();
      await channel.shutdown();
      await vi.advanceTimersByTimeAsync(0);
      expect(channel.getConnectionState()).toMatchObject({
        state: "disconnected",
        authRefusalCount: 1,
      });
    });

    it("stops trying once shut down", async () => {
      await channel.shutdown();
      const before = remote.requests.length;
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(remote.requests.length).toBe(before);
    });
  });

  it("does not send a request it could not sign", async () => {
    let failing = false;
    await open(() =>
      failing
        ? Promise.reject(new Error("key store unavailable"))
        : Promise.resolve("token"),
    );
    failing = true;
    await vi.advanceTimersByTimeAsync(2000);

    expect(remote.requests.every((request) => request.authorization)).toBe(
      true,
    );
    expect(channel.getConnectionState()).toMatchObject({
      state: "error",
      requiresAuth: false,
      authRefusalCount: 0,
    });

    failing = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(channel.getConnectionState().state).toBe("connected");
  });
});
