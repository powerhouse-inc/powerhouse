import { defaultIndexLimits, type IndexLimits } from "document-model";
import { afterEach, expect, it, vi } from "vitest";
import { captureRead, withDeadline } from "../../../src/indexes/request.js";
import {
  IndexCursorStore,
  indexRetentionBytes,
} from "../../../src/indexes/cursor-store.js";

afterEach(() => {
  vi.useRealTimers();
});

const limits: IndexLimits = {
  ...defaultIndexLimits,
  maxCursors: 3,
  maxCursorBytes: 50,
  maxPinnedSnapshots: 1,
};
const budget = (reader: string, identity: object) => ({
  reader,
  limits,
  bytes: 10,
  pin: { identity, bytes: 30 },
});

it("holds a terminal response only until delivery and leaves continuation capacity alone", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore({
    maxCursors: 3,
    maxCursorBytes: 100,
  });
  const value = { expires: Date.now() + 1000 };
  const only = { ...budget("A", {}), limits: { ...limits, maxCursors: 1 } };
  positions.hold("ready", value, "A", 60);
  expect(positions.get("ready")).toBeUndefined();
  expect(positions.get("ready", "proposed")).toEqual(value);
  positions.set("cursor", value, only);
  expect(() => positions.hold("extra", value, "A", 1)).toThrow(
    expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
  );
  positions.commit("ready");
  expect(positions.size).toBe(1);
  expect(positions.get("ready")).toBeUndefined();
  expect(positions.get("ready", "proposed")).toBeUndefined();
  positions.hold("failed", value, "A", 60);
  expect([...positions.forReader("A")].map(([id]) => id)).toEqual([
    "cursor",
    "failed",
  ]);
  positions.delete("failed");
  positions.hold("expires", { expires: Date.now() + 100 }, "A", 30);
  positions.hold("cancelled", value, "A", 30);
  expect(() => positions.hold("extra", value, "B", 0)).toThrow(
    expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
  );
  vi.advanceTimersByTime(100);
  positions.delete("cancelled");
  expect(positions.size).toBe(1);
  expect(positions.get("cursor")).toEqual(value);
  expect(() => positions.set("extra", value, only)).toThrow(
    expect.objectContaining({ code: "INDEX_LIMIT" }),
  );
  positions.hold("final", value, "B", 60);
  vi.advanceTimersByTime(900);
  expect(positions.size).toBe(0);
});

it("reclaims only the reader's finished walks for a response that fits", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore({
    maxCursors: 4,
    maxCursorBytes: 100,
  });
  const value = { expires: Date.now() + 1000 };
  const first = budget("A", {});
  positions.set("old", value, first);
  positions.set("active", value, first);
  positions.set("peer", value, budget("B", {}));
  positions.consume("old");
  positions.consume("peer");
  positions.hold("pending", value, "A", 10);
  const unavailable = expect.objectContaining({ code: "INDEX_UNAVAILABLE" });
  // The active walk still owns the pin. Its bytes cannot be refunded.
  expect(() => positions.hold("too-large", value, "A", 11)).toThrow(
    unavailable,
  );
  expect(positions.get("old")).toBe(value);
  positions.hold("fits", value, "A", 10);
  expect(positions.get("old")).toBeUndefined();
  expect(positions.get("active")).toBe(value);
  expect(positions.get("peer")).toBe(value);
  expect(positions.get("pending", "proposed")).toBe(value);
  positions.consume("active");
  positions.hold("last", value, "A", 40);
  expect(positions.get("active")).toBeUndefined();
  expect(positions.get("last", "proposed")).toBe(value);
  expect(positions.size).toBe(4);
  positions.clear();
});

it("rotates an immediate replacement at the default host byte ceiling", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore();
  const value = { expires: Date.now() + 1000 };
  const reservation = {
    reader: "A",
    limits,
    bytes: 1,
    internalBytes: 512 * 1024 * 1024,
  };
  positions.set("current", value, reservation);
  positions.set("next", value, { ...reservation, replace: "current" });
  expect(positions.get("current")).toBeUndefined();
  expect(positions.get("next")).toBe(value);
  positions.clear();
});

it("separates temporary response capacity by reader and refunds each hold once", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore({
    maxHoldsPerReader: 2,
    maxHoldBytesPerReader: 50,
  });
  const value = { expires: Date.now() + 1000 };
  const unavailable = expect.objectContaining({ code: "INDEX_UNAVAILABLE" });
  positions.hold("a", value, "A", 20);
  positions.hold("b", { expires: Date.now() + 100 }, "A", 20);
  expect(() => positions.hold("third", value, "A", 1)).toThrow(unavailable);
  positions.hold("peer", value, "B", 50);
  positions.set("walk", value, budget("A", {}));
  vi.advanceTimersByTime(100);
  expect(() => positions.hold("large", value, "A", 31)).toThrow(unavailable);
  positions.hold("c", value, "A", 30);
  positions.commit("c");
  positions.commit("c");
  expect(() => positions.hold("large", value, "A", 31)).toThrow(unavailable);
  positions.delete("a");
  positions.hold("d", value, "A", 50);
  expect(positions.get("walk")).toBe(value);
  expect(positions.get("peer", "proposed")).toBe(value);
  vi.advanceTimersByTime(900);
  expect(positions.size).toBe(0);
});

it("accounts a cut once and refunds the last reference on idle expiry", () => {
  vi.useFakeTimers();
  const onEmpty = vi.fn();
  const onDelete = vi.fn();
  const positions = new IndexCursorStore({ onEmpty, onDelete });
  const first = budget("reader", {});
  const last = Date.now() + 200;
  positions.set("one", { expires: last - 100 }, first);
  positions.set("two", { expires: last }, first);
  expect(() => positions.set("three", { expires: last }, first)).toThrow(
    expect.objectContaining({ code: "INDEX_LIMIT" }),
  );
  vi.advanceTimersByTime(100);
  expect(onDelete).toHaveBeenCalledOnce();
  expect(positions.size).toBe(1);
  expect(() =>
    positions.set("unrelated", { expires: last }, budget("reader", {})),
  ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
  positions.set("three", { expires: last }, first);
  vi.advanceTimersByTime(100);
  expect(positions.size).toBe(0);
  expect(onEmpty).toHaveBeenCalledOnce();
  expect(onDelete).toHaveBeenCalledTimes(3);
  positions.set("fresh", { expires: last + 10 }, budget("reader", {}));
  positions.clear();
  expect(onDelete).toHaveBeenCalledTimes(4);
  expect(vi.getTimerCount()).toBe(0);
});

it("declines excess reservations without expiring other readers and plans", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore({ maxCursors: 4, maxCursorBytes: 70 });
  const live = { limits, reader: "A", bytes: 10 };
  const entry = { expires: Date.now() + 60_000 };
  for (const id of ["one", "two", "three"]) positions.set(id, entry, live);
  expect(() => positions.set("four", entry, live)).toThrow(
    expect.objectContaining({ code: "INDEX_LIMIT" }),
  );
  positions.set("B", entry, budget("B", {}));
  expect(() => positions.set("C", entry, budget("C", {}))).toThrow(
    expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
  );
  for (const id of ["one", "two", "three", "B"])
    expect(positions.get(id)).toBe(entry);
  positions.delete("two");
  expect(() => positions.set("C", entry, budget("C", {}))).toThrow(
    expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
  );
  positions.delete("B");
  positions.set("C", entry, budget("C", {}));
  expect(positions.size).toBe(3);
  vi.advanceTimersByTime(60_000);
  expect(positions.size).toBe(0);
});

it("charges shared references once, counting sets and binary data", () => {
  const data = new Uint8Array(2000);
  const group = new Set<unknown>([data]);
  group.add(group);
  expect(indexRetentionBytes(group)).toBeGreaterThanOrEqual(2000);
  expect(indexRetentionBytes([group, data])).toBeLessThan(4000);
  expect(indexRetentionBytes([data, data.slice()])).toBeGreaterThanOrEqual(
    4000,
  );
});

it("keeps server-only evidence separate from reader limits and releases it once", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore({ maxCursorBytes: 120 });
  const expiring = { expires: Date.now() + 20 };
  const active = { expires: Date.now() + 40 };
  const pin = { identity: {}, bytes: 25, internalBytes: 100 };
  const hold = { reader: "A", limits, bytes: 10, pin };
  positions.set("a", expiring, hold);
  positions.set("b", active, hold);
  vi.advanceTimersByTime(20);
  expect(() => positions.set("c", active, budget("B", {}))).toThrow(
    expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
  );
  positions.delete("b");
  positions.set("d", active, { ...hold, reader: "B" });
  positions.clear();
});

it("rejects synchronous work that exceeded the deadline before a timer could run", async () => {
  vi.useFakeTimers();
  let elapsed = 0;
  const monotonic = vi
    .spyOn(performance, "now")
    .mockImplementation(() => elapsed);
  try {
    await expect(
      withDeadline(captureRead({ timeoutMs: 50 }), () => {
        elapsed = 51;
        return Promise.resolve("expired");
      }),
    ).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
  } finally {
    monotonic.mockRestore();
  }
});

it("only reclaims a consumed position after both byte budgets admit the replacement", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore({ maxCursors: 3, maxCursorBytes: 55 });
  const value = { expires: Date.now() + 1000 };
  const pin = { identity: {}, bytes: 30 };
  const holder = { reader: "r", limits, pin, bytes: 10 };
  positions.set("sibling", value, holder);
  positions.set("old", value, holder);
  const replacement = { ...holder, replace: "old" };
  expect(() =>
    positions.set("big", value, { ...replacement, bytes: 11 }),
  ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
  expect(() =>
    positions.set("staged", value, { ...replacement, defer: true }),
  ).toThrow(expect.objectContaining({ code: "INDEX_UNAVAILABLE" }));
  expect(() =>
    positions.set("foreign", value, { ...replacement, reader: "other" }),
  ).toThrow(expect.objectContaining({ code: "INDEX_CURSOR_STALE" }));
  expect(positions.get("old")).toBe(value);
  positions.set("new", value, replacement);
  expect(positions.get("sibling")).toBe(value);
  expect(positions.get("old")).toBeUndefined();
  expect(positions.get("new")).toBe(value);
  positions.clear();
  expect(positions.size).toBe(0);
});

it("retains a staged live successor past an older anchor expiry, pending delivery", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore();
  const expiry = Date.now() + 1000;
  const single = {
    reader: "r",
    limits: { ...limits, maxCursors: 1 },
    bytes: 12,
  };
  for (const reason of ["withdraw", "expire"]) {
    positions.set("active", { expires: expiry }, single);
    positions.set(
      "pending",
      { expires: expiry + 100 },
      { ...single, replace: "active", defer: true },
    );
    if (reason === "withdraw") positions.delete("active");
    else vi.advanceTimersByTime(1000);
    expect(positions.get("pending")).toBeUndefined();
    positions.commit("pending");
    expect(positions.get("pending")).toEqual({ expires: expiry + 100 });
    expect(positions.size).toBe(1);
    positions.delete("pending");
    expect(vi.getTimerCount()).toBe(0);
  }
});

it("keeps private live evidence out of the reader quota but in host reservations", () => {
  vi.useFakeTimers();
  const positions = new IndexCursorStore({ maxCursorBytes: 120 });
  const value = { expires: Date.now() + 500 };
  const budget = { reader: "r", limits, bytes: 10, internalBytes: 80 };
  positions.set("active", value, budget);
  expect(() => positions.set("full", value, budget)).toThrow(
    expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
  );
  positions.set("other", value, { ...budget, internalBytes: 40 });
  positions.delete("active");
  positions.set("replacement", value, budget);
  positions.clear();
  expect(() =>
    positions.set("bad", value, { ...budget, internalBytes: 9 }),
  ).toThrow(expect.objectContaining({ code: "INDEX_UNAVAILABLE" }));
});
