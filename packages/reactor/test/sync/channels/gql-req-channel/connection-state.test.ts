import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IQueue } from "../../../../src/queue/interfaces.js";
import { GqlRequestChannel } from "../../../../src/sync/channels/gql-req-channel.js";
import { IntervalPollTimer } from "../../../../src/sync/channels/interval-poll-timer.js";
import type { ConnectionStateSnapshot } from "../../../../src/sync/types.js";
import {
  ManualPollTimer,
  createMockCursorStorage,
  createMockFetch,
  createMockLogger,
  createMockOperationIndex,
  createMockSyncOperation,
  createTestConfig,
  successFetch,
} from "./test-helpers.js";

describe("GqlRequestChannel Connection State", () => {
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    vi.useFakeTimers();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("starts in connecting state", () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      new ManualPollTimer(),
    );

    expect(channel.getConnectionState().state).toBe("connecting");
  });

  it("stays connecting after init, until a poll has completed", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;
    const manualTimer = new ManualPollTimer();

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    expect(channel.getConnectionState().state).toBe("connecting");
    expect(channel.getConnectionState().lastSuccessUtcMs).toBe(0);

    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");
    expect(channel.getConnectionState().lastSuccessUtcMs).toBeGreaterThan(0);
  });

  it("reports connected after init when its timer is paused and polls only on demand", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;
    const timer = new IntervalPollTimer(
      { totalSize: () => Promise.resolve(0) } as unknown as IQueue,
      { startPaused: true },
    );

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      timer,
    );

    await channel.init();
    expect(channel.getConnectionState().state).toBe("connected");
    await channel.shutdown();
  });

  it("does not let a success from before a channel-not-found recovery count as connected", async () => {
    let polls = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      polls++;
      if (polls === 2) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({ errors: [{ message: "Channel not found" }] }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");

    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("reconnecting");

    await vi.advanceTimersByTimeAsync(100);
    expect(channel.getConnectionState().state).toBe("connecting");

    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");
    await channel.shutdown();
  });

  it("clears requiresAuth once a push succeeds, before any poll", async () => {
    // Flush the second entry at 500 ms before the retry sends the whole outbox.
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    let pushes = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      if (body.query.includes("pushSyncEnvelopes")) {
        pushes++;
        if (pushes === 1) {
          return {
            ok: false,
            status: 401,
            statusText: "Unauthorized",
            json: () => Promise.resolve({}),
          };
        }
        return {
          ok: true,
          json: () => Promise.resolve({ data: { pushSyncEnvelopes: true } }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      new ManualPollTimer(),
    );

    await channel.init();
    channel.outbox.add(createMockSyncOperation("op-1", "remote-1", 1));
    await vi.waitFor(() => {
      expect(channel.getConnectionState().requiresAuth).toBe(true);
    });

    channel.outbox.add(createMockSyncOperation("op-2", "remote-1", 2));
    await vi.waitFor(() => {
      expect(pushes).toBe(2);
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(channel.getConnectionState().state).not.toBe("error");
    expect(channel.getConnectionState().requiresAuth).toBe(false);
    await channel.shutdown();
  });

  it("does not leave error on a successful push once the poll loop has stopped", async () => {
    let polls = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      if (body.query.includes("pushSyncEnvelopes")) {
        return {
          ok: true,
          json: () => Promise.resolve({ data: { pushSyncEnvelopes: true } }),
        };
      }
      polls++;
      if (polls === 2) {
        return {
          ok: false,
          status: 400,
          statusText: "Bad Request",
          json: () => Promise.resolve({}),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");

    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("error");
    expect(manualTimer.isRunning()).toBe(false);

    channel.outbox.add(createMockSyncOperation("op-1", "remote-1", 1));
    await vi.waitFor(() => {
      expect(
        mockFetch.mock.calls.some(([, init]) =>
          String((init as RequestInit).body).includes("pushSyncEnvelopes"),
        ),
      ).toBe(true);
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(channel.getConnectionState().state).toBe("error");
    await channel.shutdown();
  });

  it("keeps a stopped poll loop's error through a recoverable push failure", async () => {
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      if (body.query.includes("pushSyncEnvelopes")) {
        return {
          ok: false,
          status: 503,
          statusText: "Service Unavailable",
          json: () => Promise.resolve({}),
        };
      }
      return {
        ok: false,
        status: 400,
        statusText: "Bad Request",
        json: () => Promise.resolve({}),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("error");

    channel.outbox.add(createMockSyncOperation("op-1", "remote-1", 1));
    await vi.waitFor(() => {
      expect(
        mockFetch.mock.calls.some(([, init]) =>
          String((init as RequestInit).body).includes("pushSyncEnvelopes"),
        ),
      ).toBe(true);
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(channel.getConnectionState().state).toBe("error");
    await channel.shutdown();
  });

  it("transitions to connected after successful poll", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;
    const manualTimer = new ManualPollTimer();

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");
  });

  it("transitions to error on poll error", async () => {
    let callCount = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      callCount++;
      if (callCount >= 1) {
        return {
          ok: false,
          json: () => Promise.resolve({}),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    expect(channel.getConnectionState().state).toBe("connecting");

    await manualTimer.tick().catch(() => {});
    expect(channel.getConnectionState().state).toBe("error");
    await channel.shutdown();
  });

  it("transitions to reconnecting on channel-not-found", async () => {
    let callCount = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      callCount++;
      if (callCount === 1) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              errors: [{ message: "Channel not found" }],
            }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();

    // poll triggers channel-not-found
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("reconnecting");

    // recovery runs async via void - advance timers to let it resolve. A
    // successful re-touch restarts the loop but completes no poll, so the
    // channel goes back to "connecting" rather than claiming "connected".
    await vi.advanceTimersByTimeAsync(100);
    expect(channel.getConnectionState().state).toBe("connecting");

    // The poll that follows is what earns it.
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");
    await channel.shutdown();
  });

  it("transitions to error on failed recovery", async () => {
    let callCount = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        callCount++;
        if (callCount > 1) {
          // second touchChannel (recovery) fails
          return {
            ok: false,
            json: () => Promise.resolve({}),
          };
        }
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      // poll returns channel-not-found
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            errors: [{ message: "Channel not found" }],
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("reconnecting");

    await vi.advanceTimersByTimeAsync(100);
    expect(channel.getConnectionState().state).toBe("error");
    await channel.shutdown();
  });

  it("stays connected when dead letter is added (quarantine is in SyncManager)", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;
    const manualTimer = new ManualPollTimer();

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");

    const syncOp = createMockSyncOperation("op-1", "remote-1", 1);
    channel.deadLetter.add(syncOp);
    expect(channel.getConnectionState().state).toBe("connected");
    await channel.shutdown();
  });

  it("transitions to disconnected on shutdown", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      new ManualPollTimer(),
    );

    await channel.init();
    expect(channel.getConnectionState().state).toBe("connecting");

    await channel.shutdown();
    expect(channel.getConnectionState().state).toBe("disconnected");
  });

  it("invokes callbacks with correct snapshot on transition", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    const snapshots: ConnectionStateSnapshot[] = [];
    channel.onConnectionStateChange((snapshot) => {
      snapshots.push({ ...snapshot });
    });

    // init starts the loop but completes no poll, so there is no transition
    // out of the initial "connecting" to report.
    await channel.init();
    expect(snapshots).toHaveLength(0);

    await manualTimer.tick();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].state).toBe("connected");

    await channel.shutdown();
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1].state).toBe("disconnected");
  });

  it("unsubscribe prevents further callbacks", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;
    const manualTimer = new ManualPollTimer();

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    const snapshots: ConnectionStateSnapshot[] = [];
    const unsubscribe = channel.onConnectionStateChange((snapshot) => {
      snapshots.push({ ...snapshot });
    });

    await channel.init();
    await manualTimer.tick();
    expect(snapshots).toHaveLength(1);

    unsubscribe();

    await channel.shutdown();
    // no new callback after unsubscribe
    expect(snapshots).toHaveLength(1);
  });

  it("reports the end of a paged pull while staying connected", async () => {
    let polls = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      polls++;
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: polls === 1,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;
    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );
    const snapshots: ConnectionStateSnapshot[] = [];
    channel.onConnectionStateChange((snapshot) => {
      snapshots.push({ ...snapshot });
    });

    await channel.init();
    await manualTimer.tick();
    expect(snapshots.map((s) => [s.state, s.receivingPages])).toEqual([
      ["connected", true],
    ]);
    await manualTimer.tick();
    expect(snapshots.map((s) => [s.state, s.receivingPages])).toEqual([
      ["connected", true],
      ["connected", false],
    ]);
    await manualTimer.tick();
    expect(snapshots).toHaveLength(2);
  });

  it("reports a paused timer's first poll while it already reads connected", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;
    class PausedPollTimer extends ManualPollTimer {
      isPaused(): boolean {
        return true;
      }
    }
    const timer = new PausedPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      timer,
    );
    const snapshots: ConnectionStateSnapshot[] = [];
    channel.onConnectionStateChange((snapshot) => {
      snapshots.push({ ...snapshot });
    });

    await channel.init();
    expect(snapshots.map((s) => s.state)).toEqual(["connected"]);
    expect(snapshots[0].lastSuccessUtcMs).toBe(0);

    await timer.tick();
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1].state).toBe("connected");
    expect(snapshots[1].lastSuccessUtcMs).toBeGreaterThan(0);

    await timer.tick();
    expect(snapshots).toHaveLength(2);
    await channel.shutdown();
  });

  it("ends paging when polling is cut off and pushes what paging held back", async () => {
    let polls = 0;
    let pushes = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      if (body.query.includes("pushSyncEnvelopes")) {
        pushes++;
        return {
          ok: true,
          json: () => Promise.resolve({ data: { pushSyncEnvelopes: true } }),
        };
      }
      polls++;
      if (polls === 2) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              errors: [{ message: "Channel not found" }],
            }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: true,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;
    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().receivingPages).toBe(true);

    channel.outbox.add(createMockSyncOperation("op-1", "remote-1", 1));
    await vi.advanceTimersByTimeAsync(600);
    expect(pushes).toBe(0);

    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("reconnecting");
    expect(channel.getConnectionState().receivingPages).toBe(false);

    await vi.advanceTimersByTimeAsync(100);
    expect(pushes).toBe(1);

    await channel.shutdown();
    expect(channel.getConnectionState().receivingPages).toBe(false);
  });

  it("no-op transitions do not fire callbacks", async () => {
    global.fetch = successFetch() as unknown as typeof global.fetch;
    const manualTimer = new ManualPollTimer();

    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    const snapshots: ConnectionStateSnapshot[] = [];
    channel.onConnectionStateChange((snapshot) => {
      snapshots.push({ ...snapshot });
    });

    await channel.init();
    await manualTimer.tick();
    expect(snapshots).toHaveLength(1);

    // poll success while already connected should not fire callback
    await manualTimer.tick();
    expect(snapshots).toHaveLength(1);
  });

  it("push recoverable error transitions to reconnecting", async () => {
    let pushCount = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      if (body.query.includes("pushSyncEnvelopes")) {
        pushCount++;
        if (pushCount === 1) {
          // Recoverable error (network failure)
          throw new Error("Network timeout");
        }
        return {
          ok: true,
          json: () => Promise.resolve({ data: { pushSyncEnvelopes: true } }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig({ retryBaseDelayMs: 100, retryMaxDelayMs: 200 }),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");

    const syncOp = createMockSyncOperation("op-1", "remote-1", 1);
    channel.outbox.add(syncOp);

    // Wait for the async push to settle (fire-and-forget promise chain)
    await vi.waitFor(() => {
      expect(channel.getConnectionState().state).toBe("reconnecting");
    });
    expect(channel.getConnectionState().pushBlocked).toBe(true);

    await channel.shutdown();
  });

  it("push unrecoverable error transitions to error", async () => {
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      if (body.query.includes("pushSyncEnvelopes")) {
        // Unrecoverable error (GraphQL server rejection)
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              errors: [{ message: "Validation failed" }],
            }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");

    const syncOp = createMockSyncOperation("op-1", "remote-1", 1);
    channel.outbox.add(syncOp);

    await vi.waitFor(() => {
      expect(channel.getConnectionState().state).toBe("error");
    });
    // GraphQL validation rejection is not an auth failure.
    expect(channel.getConnectionState().requiresAuth).toBe(false);
    await channel.shutdown();
  });

  it("push channel-not-found recovers by re-touching and retries the push", async () => {
    let pushCount = 0;
    let touchCount = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        touchCount++;
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      if (body.query.includes("pushSyncEnvelopes")) {
        pushCount++;
        if (pushCount === 1) {
          // remote dropped the channel
          return {
            ok: true,
            json: () =>
              Promise.resolve({
                errors: [{ message: "Channel not found: channel-1" }],
              }),
          };
        }
        return {
          ok: true,
          json: () => Promise.resolve({ data: { pushSyncEnvelopes: true } }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig({ retryBaseDelayMs: 10, retryMaxDelayMs: 20 }),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    expect(touchCount).toBe(1);

    const syncOp = createMockSyncOperation("op-1", "remote-1", 1);
    channel.outbox.add(syncOp);

    // first push fails with channel-not-found -> recovery re-touches the channel,
    // then the blocked push is retried and succeeds. The re-touch completes no
    // poll, so the channel reads "connecting" rather than claiming connected.
    await vi.runAllTimersAsync();
    await vi.waitFor(() => {
      expect(channel.getConnectionState().state).toBe("connecting");
    });

    expect(touchCount).toBe(2); // init + recovery
    expect(pushCount).toBe(2); // failed push + retried push
    expect(channel.getConnectionState().pushBlocked).toBe(false);
    // the operation was retried, not dead-lettered
    expect(channel.deadLetter.items.length).toBe(0);
    await channel.shutdown();
  });

  it("snapshot includes correct failure counts", async () => {
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      return {
        ok: false,
        json: () => Promise.resolve({}),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();

    await manualTimer.tick().catch(() => {});
    const snapshot = channel.getConnectionState();
    expect(snapshot.state).toBe("error");
    expect(snapshot.failureCount).toBe(1);
    expect(snapshot.lastFailureUtcMs).toBeGreaterThan(0);
    await channel.shutdown();
  });

  it("401 poll error transitions to error and keeps polling", async () => {
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      return {
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        json: () => Promise.resolve({}),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await expect(manualTimer.tick()).rejects.toThrow("401 Unauthorized");

    expect(channel.getConnectionState().state).toBe("error");
    expect(channel.getConnectionState().requiresAuth).toBe(true);
    expect(manualTimer.isRunning()).toBe(true);
    await channel.shutdown();
  });

  it("Forbidden GraphQL poll error sets requiresAuth", async () => {
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      // Switchboard returns HTTP 200 with a Forbidden error in the body.
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            errors: [
              {
                message:
                  "Forbidden: insufficient permissions to read this document",
              },
            ],
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick().catch(() => {});

    expect(channel.getConnectionState().state).toBe("error");
    expect(channel.getConnectionState().requiresAuth).toBe(true);
    await channel.shutdown();
  });

  it("500 poll error allows timer retry", async () => {
    let pollCount = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      pollCount++;
      if (pollCount === 1) {
        return {
          ok: false,
          status: 500,
          statusText: "Internal Server Error",
          json: () => Promise.resolve({}),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();

    // First poll: 500 error (recoverable) - rethrown by handlePollError
    await manualTimer.tick().catch(() => {});
    expect(channel.getConnectionState().state).toBe("error");
    expect(channel.getConnectionState().requiresAuth).toBe(false);
    expect(manualTimer.isRunning()).toBe(true);

    // Second poll succeeds - timer is still running
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("connected");
    await channel.shutdown();
  });

  it("recovery with auth error reports it and leaves the poll loop stopped", async () => {
    let touchCount = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        touchCount++;
        if (touchCount > 1) {
          return {
            ok: false,
            status: 403,
            statusText: "Forbidden",
            json: () => Promise.resolve({}),
          };
        }
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            errors: [{ message: "Channel not found" }],
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig(),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("reconnecting");

    await vi.advanceTimersByTimeAsync(100);
    expect(channel.getConnectionState().state).toBe("error");
    expect(channel.getConnectionState().requiresAuth).toBe(true);
    // The loop restarts only once the channel is registered again.
    expect(manualTimer.isRunning()).toBe(false);
    await channel.shutdown();
  });

  it("recovery with network error retries with backoff", async () => {
    // pin backoff jitter so the retry fires at a deterministic 75ms
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    let touchCount = 0;
    const mockFetch = createMockFetch((body) => {
      if (body.query.includes("touchChannel")) {
        touchCount++;
        if (touchCount === 2) {
          throw new Error("Network timeout");
        }
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              data: { touchChannel: { success: true, ackOrdinal: 0 } },
            }),
        };
      }
      if (body.query.includes("pollSyncEnvelopes")) {
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              errors: [{ message: "Channel not found" }],
            }),
        };
      }
      return {
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              pollSyncEnvelopes: {
                envelopes: [],
                ackOrdinal: 0,
                deadLetters: [],
                hasMore: false,
              },
            },
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;

    const manualTimer = new ManualPollTimer();
    const channel = new GqlRequestChannel(
      createMockLogger(),
      "channel-1",
      "remote-1",
      createMockCursorStorage(),
      createTestConfig({ retryBaseDelayMs: 100, retryMaxDelayMs: 200 }),
      createMockOperationIndex(),
      manualTimer,
    );

    await channel.init();
    await manualTimer.tick();
    expect(channel.getConnectionState().state).toBe("reconnecting");

    // First recovery attempt fails with network error (recoverable)
    await vi.advanceTimersByTimeAsync(50);
    expect(channel.getConnectionState().state).toBe("reconnecting");

    // Advance past backoff delay - second recovery attempt succeeds. It
    // restarts the loop without completing a poll, so the channel is back to
    // "connecting" rather than reporting a connection it has not proved.
    await vi.advanceTimersByTimeAsync(500);
    expect(channel.getConnectionState().state).toBe("connecting");
    expect(channel.getConnectionState().lastSuccessUtcMs).toBe(0);
    await channel.shutdown();
  });
});
