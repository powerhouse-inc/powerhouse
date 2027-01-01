import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { label, route } from "./host.js";
import { byLabel } from "./plans.js";

function callbacks() {
  return { invalidate: vi.fn(), error: vi.fn() };
}

describe("authorized router subscriptions", () => {
  beforeEach(() => vi.useFakeTimers({ now: Date.UTC(2026, 4, 1) }));
  afterEach(() => vi.useRealTimers());

  it("establishes a live baseline and coalesces only visible changes into a one-shot data-free notification", async () => {
    const { read, east, west, hidden, listeners, notify } = route();
    const handlers = callbacks();
    east.inputs = [label("ea", "A", 1)];
    west.inputs = [label("wb", "B", 2)];
    hidden.add("wb");
    const subscription = await read.subscribeIndex(
      byLabel,
      { limit: 1 },
      handlers,
    );
    expect(subscription.page).toEqual({
      coverage: "eventual",
      partial: false,
      results: [east.inputs[0].hit],
    });
    expect(east.listeners.size).toBe(1);
    expect(west.listeners.size).toBe(1);
    west.inputs = [label("wb", "B", 3)];
    west.notify();
    notify({ kind: "purge", documentId: "unknown" });
    await vi.advanceTimersByTimeAsync(1);
    expect(handlers.invalidate).not.toHaveBeenCalled();
    hidden.delete("wb");
    notify();
    west.notify();
    east.notify();
    expect(handlers.invalidate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(handlers.invalidate.mock.calls).toEqual([[]]);
    expect(handlers.error).not.toHaveBeenCalled();
    expect(east.listeners.size + west.listeners.size + listeners.size).toBe(0);
    west.notify();
    subscription.unsubscribe();
    subscription.unsubscribe();
    await vi.advanceTimersByTimeAsync(1000);
    expect(handlers.invalidate).toHaveBeenCalledTimes(1);
  });

  it("does not wait for a quiet feed after confirming a change", async () => {
    const { read, east } = route();
    const handlers = callbacks();
    const sub = await read.subscribeIndex(byLabel, {}, handlers);
    east.inputs = [label("ea", "A")];
    east.beforeRead = () => {
      east.notify();
      return Promise.resolve();
    };
    east.notify();
    await vi.advanceTimersByTimeAsync(3);
    sub.unsubscribe();
    expect(handlers.invalidate.mock.calls).toEqual([[]]);
    expect(handlers.error).not.toHaveBeenCalled();
  });

  it("observes a publication while handing off the initial baseline", async () => {
    const { read, east } = route();
    const handlers = callbacks();
    east.inputs = [label("ea", "A")];
    east.validate = () => {
      if (east.inputs[0].hit?.key[0] === "A") {
        east.inputs = [label("ea", "B")];
        east.notify();
      }
      return true;
    };
    const subscription = await read.subscribeIndex(byLabel, {}, handlers);
    expect(subscription.page.results[0].key).toEqual(["A"]);
    expect(handlers.invalidate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(handlers.invalidate.mock.calls).toEqual([[]]);
    expect(handlers.error).not.toHaveBeenCalled();
  });

  it("checks a newly visible projection error again before signaling a strict reader", async () => {
    const { read, east } = route();
    const handlers = callbacks();
    const failure = {
      documentId: "ea",
      dependency: byLabel.dependencies[0],
      failure: "PH-DM-INDEX-INPUT",
    };
    await read.subscribeIndex(
      byLabel,
      { failOnProjectionError: true },
      handlers,
    );
    east.inputs = [failure];
    east.beforeRead = () => {
      if (east.tokens.length === 3) east.inputs = [];
      return Promise.resolve();
    };
    east.notify();
    await vi.advanceTimersByTimeAsync(1);
    expect(handlers.invalidate).not.toHaveBeenCalled();
    expect(handlers.error).not.toHaveBeenCalled();
    east.inputs = [failure];
    east.notify();
    await vi.advanceTimersByTimeAsync(1);
    expect(handlers.invalidate.mock.calls).toEqual([[]]);
  });

  it("cancels delivery when a changed page reverts during the final check", async () => {
    const { read, east } = route();
    const handlers = callbacks();
    east.inputs = [label("ea", "A")];
    const sub = await read.subscribeIndex(byLabel, {}, handlers);
    east.inputs = [label("ea", "B")];
    east.beforeRead = () => {
      if (east.tokens.length === 3) east.inputs = [label("ea", "A")];
      return Promise.resolve();
    };
    east.notify();
    await vi.advanceTimersByTimeAsync(1);
    expect(east.tokens).toHaveLength(3);
    expect(handlers.invalidate).not.toHaveBeenCalled();
    expect(handlers.error).not.toHaveBeenCalled();
    east.inputs = [label("ea", "B")];
    east.notify();
    sub.unsubscribe();
    await vi.advanceTimersByTimeAsync(1);
    expect(handlers.invalidate).not.toHaveBeenCalled();
  });

  it.each(["session", "container", "unavailable", "reset"] as const)(
    "ends a queued delivery on loss of %s",
    async (cause) => {
      const { read, east, state, notify, listeners } = route();
      const handlers = callbacks();
      await read.subscribeIndex(byLabel, {}, handlers);
      east.inputs = [label("ea")];
      east.notify();
      if (cause === "session") state.active = false;
      if (cause === "container") east.container = "deny";
      if (cause === "unavailable" || cause === "reset") notify({ kind: cause });
      await vi.advanceTimersByTimeAsync(2);
      expect(handlers.error).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          code:
            cause === "session" || cause === "container"
              ? "INDEX_DENIED"
              : "INDEX_UNAVAILABLE",
        }),
      );
      expect(handlers.invalidate).not.toHaveBeenCalled();
      expect(listeners.size).toBe(0);
      expect(east.listeners.size).toBe(0);
    },
  );

  it("tracks quiet expiry and explicit abort independently of backend writes", async () => {
    const { read, east, state } = route();
    state.expiresAt = Date.now() + 30;
    const expired = callbacks();
    const aborted = callbacks();
    const controller = new AbortController();
    await read.subscribeIndex(byLabel, {}, expired);
    await read.subscribeIndex(byLabel, { signal: controller.signal }, aborted);
    expect(east.listeners.size).toBe(2);
    controller.abort();
    expect(east.listeners.size).toBe(1);
    await vi.advanceTimersByTimeAsync(32);
    expect(expired.error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "INDEX_DENIED" }),
    );
    expect(expired.invalidate).not.toHaveBeenCalled();
    expect(aborted.invalidate).not.toHaveBeenCalled();
    expect(aborted.error).not.toHaveBeenCalled();
    expect(east.listeners.size).toBe(0);
  });

  it("follows the caller signal on a returned page independently of future notifications", async () => {
    const { read, east, west } = route();
    const controller = new AbortController();
    east.inputs = [label("ea")];
    west.inputs = [label("wb")];
    const { page, unsubscribe } = await read.subscribeIndex(
      byLabel,
      { limit: 1, signal: controller.signal },
      callbacks(),
    );
    unsubscribe();
    expect((await page.next!()).results[0].documentId).toBe("wb");
    controller.abort();
    await expect(page.next!()).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
  });

  it("rejects unobservable hosts and snapshot or cursor registrations before reading any inputs", async () => {
    const { read } = route(byLabel, { watch: undefined });
    expect((await read.inspectIndexes()).entries[0].modes.subscribe).toBe(
      false,
    );
    await expect(
      read.subscribeIndex(byLabel, {}, callbacks()),
    ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
    const available = route();
    await expect(
      available.read.subscribeIndex(byLabel, { snapshot: true }, callbacks()),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    await expect(
      available.read.subscribeIndex(
        byLabel,
        { cursor: "elsewhere" },
        callbacks(),
      ),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    expect(available.east.tokens).toHaveLength(0);
  });

  it("refuses overflow without eviction and cleans up on expiration, reset and visible purge", async () => {
    const { read, east, west, notify, listeners } = route(byLabel, {
      maxCursors: 2,
    });
    east.inputs = [label("ea")];
    west.inputs = [label("wb")];
    const snapshot = () =>
      read.queryIndex(byLabel, { limit: 1, snapshot: true });
    const first = await snapshot();
    const second = await snapshot();
    await expect(snapshot()).rejects.toMatchObject({ code: "INDEX_LIMIT" });
    expect((await first.next!()).results[0].documentId).toBe("wb");
    notify({ kind: "purge", documentId: "hidden" });
    expect((await second.next!()).results[0].documentId).toBe("wb");
    notify({ kind: "purge", documentId: "wb" });
    await expect(first.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    await expect(second.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    const reset = await snapshot();
    notify({ kind: "reset" });
    await expect(reset.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    const expired = await snapshot();
    await vi.advanceTimersByTimeAsync(60_001);
    await expect(expired.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    expect(listeners.size).toBe(0);
  });
});
