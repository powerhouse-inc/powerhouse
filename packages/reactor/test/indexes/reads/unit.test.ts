import { expect, it, vi } from "vitest";
import { FreshReads } from "../../../src/indexes/reads.js";

it("issues a fresh read for every overlap and isolates the result of each reader", async () => {
  const reads = new FreshReads<{ state: { count: number } }>();
  const held = Promise.withResolvers<void>();
  let count = 1;
  const load = vi.fn(async () => {
    const state = { count };
    await held.promise;
    return { state };
  });
  const before = reads.read("same", load);
  count++;
  const a = reads.read("same", load);
  const b = reads.read("same", load);
  const c = reads.read("same", load);
  expect(load).toHaveBeenCalledTimes(1);
  held.resolve();
  expect((await before).state.count).toBe(1);
  (await a).state.count = 19;
  expect((await b).state.count).toBe(2);
  (await b).state.count = 20;
  expect((await c).state.count).toBe(2);
  expect(load).toHaveBeenCalledTimes(2);
  count++;
  expect((await reads.read("same", load)).state.count).toBe(3);
  expect(load).toHaveBeenCalledTimes(3);
});

it("drops queued cancellations, and cancels issued work only after the last reader leaves", async () => {
  const reads = new FreshReads<number>();
  const held = Promise.withResolvers<number>();
  const shared = Promise.withResolvers<number>();
  const start = Promise.withResolvers<AbortSignal>();
  const load = (signal: AbortSignal) => {
    start.resolve(signal);
    return shared.promise;
  };
  const [a, b, c, d] = Array.from({ length: 4 }, () => new AbortController());
  const first = reads.read("x", () => held.promise);
  const skipped = vi.fn(() => Promise.resolve(-1));
  const queued = reads.read("x", skipped, a.signal);
  a.abort("queued");
  await expect(queued).rejects.toBe("queued");
  const left = reads.read("x", load, b.signal);
  const right = reads.read("x", load, c.signal);
  held.resolve(1);
  expect(await first).toBe(1);
  const active = await start.promise;
  expect(skipped).not.toHaveBeenCalled();
  b.abort("left");
  await expect(left).rejects.toBe("left");
  expect(active.aborted).toBe(false);
  const next = Promise.withResolvers<number>();
  const nextRead = reads.read("x", () => next.promise, d.signal);
  c.abort("right");
  await expect(right).rejects.toBe("right");
  expect(active.aborted).toBe(true);

  // The abandoned driver may ignore cancellation and complete late.
  shared.resolve(2);
  await shared.promise;
  const fresh = vi.fn(() => Promise.resolve(4));
  const after = reads.read("x", fresh);
  expect(fresh).not.toHaveBeenCalled();
  next.resolve(3);
  expect(await nextRead).toBe(3);
  expect(await after).toBe(4);
  await expect(reads.read("x", skipped, c.signal)).rejects.toBe("right");
  expect(skipped).not.toHaveBeenCalled();
});

it("never attaches a fresh batch to a prior failure or to an unrelated key", async () => {
  const reads = new FreshReads<number>();
  const held = Promise.withResolvers<number>();
  const first = reads.read("a", () => held.promise);
  const next = reads.read("a", () => Promise.resolve(3));
  expect(await reads.read("b", () => Promise.resolve(1))).toBe(1);
  held.reject(new Error("first"));
  await expect(first).rejects.toThrow("first");
  expect(await next).toBe(3);
  await expect(
    reads.read("a", () => {
      throw new Error("second");
    }),
  ).rejects.toThrow("second");
  expect(await reads.read("a", () => Promise.resolve(4))).toBe(4);
});
