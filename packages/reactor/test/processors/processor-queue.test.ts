import {
  purgeDocumentAction,
  purgeMarkerOperation,
  type OperationWithContext,
} from "@powerhousedao/shared/document-model";
import type {
  IProcessor,
  ProcessorFilter,
} from "@powerhousedao/shared/processors";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_MERGED_OPERATIONS,
  ProcessorQueue,
  type ProcessorCursorState,
  type ProcessorProgressState,
} from "../../src/processors/processor-queue.js";
import {
  BackfillSlots,
  type IBackfillSlots,
} from "../../src/processors/backfill-slots.js";
import { CatchUpPriority } from "../../src/processors/catch-up-priority.js";
import {
  ProcessorStats,
  ProcessorTimingSettings,
} from "../../src/processors/processor-stats.js";
import type { PagedResults } from "../../src/shared/types.js";
import { createMockLogger, deferred } from "../factories.js";

function op(ordinal: number, documentId = "doc"): OperationWithContext {
  return {
    operation: {
      id: `op-${ordinal}`,
      index: ordinal,
      skip: 0,
      hash: `hash-${ordinal}`,
      timestampUtcMs: new Date(0).toISOString(),
      action: {
        id: `action-${ordinal}`,
        type: "SET_NAME",
        scope: "global",
        timestampUtcMs: new Date(0).toISOString(),
        input: {},
      },
    },
    context: {
      documentId,
      documentType: "test/doc",
      scope: "global",
      branch: "main",
      ordinal,
    },
  };
}

function markerOp(ordinal: number, documentId: string): OperationWithContext {
  const operation = purgeMarkerOperation(
    purgeDocumentAction({
      documentId,
      documentType: "test/doc",
      requestId: "r",
    }),
  );
  return {
    operation,
    context: {
      documentId,
      documentType: "test/doc",
      scope: "document",
      branch: "main",
      ordinal,
    },
  };
}

function ordinals(ops: OperationWithContext[]): number[] {
  return ops.map((o) => o.context.ordinal);
}

// Pages of `size` from an in-memory index, as getSinceOrdinal returns them.
function pagedIndex(
  index: OperationWithContext[],
  size = 100,
): (ordinal: number) => Promise<PagedResults<OperationWithContext>> {
  const pageFrom = (ordinal: number): PagedResults<OperationWithContext> => {
    const after = index.filter((o) => o.context.ordinal > ordinal);
    const results = after.slice(0, size);
    const last = results.at(-1);
    return {
      results,
      options: { cursor: "", limit: size },
      next:
        after.length > size && last
          ? () => Promise.resolve(pageFrom(last.context.ordinal))
          : undefined,
    };
  };
  return (ordinal) => Promise.resolve(pageFrom(ordinal));
}

type Harness = {
  queue: ProcessorQueue;
  cursor: ProcessorCursorState;
  progress: ProcessorProgressState;
  delivered: number[][];
  persisted: ProcessorCursorState[];
  processor: IProcessor & { onOperations: ReturnType<typeof vi.fn> };
};

function harness(
  options: {
    lastOrdinal?: number;
    floor?: number;
    filter?: ProcessorFilter;
    index?: OperationWithContext[];
    readSince?: (
      ordinal: number,
      limit: number,
    ) => Promise<PagedResults<OperationWithContext>>;
    onOperations?: (ops: OperationWithContext[]) => Promise<void>;
    onDisconnect?: () => Promise<void>;
    routedThrough?: () => number;
    confirmedThrough?: () => number;
    purged?: (ids: string[]) => Promise<ReadonlySet<string>>;
    lookupRetryMs?: number;
    lookupRetries?: number;
    backfillSlots?: IBackfillSlots;
    betweenPages?: (closing: AbortSignal) => Promise<void>;
    pageSize?: () => number;
    quickReplay?: boolean;
    stats?: ProcessorStats;
  } = {},
): Harness {
  const delivered: number[][] = [];
  const persisted: ProcessorCursorState[] = [];
  const cursor: ProcessorCursorState = {
    lastOrdinal: options.lastOrdinal ?? 0,
    status: "active",
    lastError: undefined,
    lastErrorTimestamp: undefined,
  };
  const progress: ProcessorProgressState = {
    runFrom: cursor.lastOrdinal,
    phase: "live",
  };
  const processor = {
    onOperations: vi.fn(async (ops: OperationWithContext[]) => {
      if (options.onOperations) await options.onOperations(ops);
      delivered.push(ordinals(ops));
    }),
    onDisconnect: vi.fn(options.onDisconnect ?? (() => Promise.resolve())),
  };
  const queue = new ProcessorQueue({
    processorId: "p",
    processor,
    filter: options.filter ?? {},
    cursor,
    progress,
    floor: options.floor ?? 0,
    stats: options.stats ?? ProcessorStats.disabled("p"),
    readSince: options.readSince ?? pagedIndex(options.index ?? []),
    routedThrough: options.routedThrough ?? (() => Number.MAX_SAFE_INTEGER),
    confirmedThrough:
      options.confirmedThrough ?? (() => Number.MAX_SAFE_INTEGER),
    persist: (state) => {
      persisted.push({ ...state });
      return Promise.resolve();
    },
    purged: options.purged ?? (() => Promise.resolve(new Set())),
    lookupRetryMs: options.lookupRetryMs ?? 1,
    lookupRetries: options.lookupRetries,
    backfillSlots: options.backfillSlots,
    betweenPages: options.betweenPages,
    pageSize: options.pageSize,
    quickReplay: options.quickReplay,
    logger: createMockLogger(),
  });
  return { queue, cursor, progress, delivered, persisted, processor };
}

describe("ProcessorQueue", () => {
  describe("quick replays", () => {
    const four = [op(1), op(2), op(3), op(4)];
    /** Two replays on one slot; the second is queued during the first's page 1. */
    async function share(first: boolean, second: boolean) {
      const slots = new BackfillSlots(1);
      const order: string[] = [];
      const replay = (name: string, quickReplay: boolean, start?: () => void) =>
        harness({
          readSince: pagedIndex(four, 2),
          backfillSlots: slots,
          quickReplay,
          onOperations: (ops) => {
            order.push(`${name} ${ordinals(ops).join(",")}`);
            start?.();
            return Promise.resolve();
          },
        });
      const b = replay("b", second);
      let other: Promise<unknown> | undefined;
      const a = replay("a", first, () => {
        other ??= b.queue.backfill();
      });
      await a.queue.backfill();
      await other;
      expect(a.delivered).toEqual([
        [1, 2],
        [3, 4],
      ]);
      expect(a.cursor.lastOrdinal).toBe(4);
      expect(b.cursor.lastOrdinal).toBe(4);
      return order;
    }

    it("lets a quick replay in between the pages of a slow one, which then goes on", async () => {
      expect(await share(false, true)).toEqual([
        "a 1,2",
        "b 1,2",
        "b 3,4",
        "a 3,4",
      ]);
    });

    it.each([
      ["slow", false, false],
      ["quick", true, true],
      ["quick, with a slow one waiting,", true, false],
    ])("lets a %s replay finish first otherwise", async (_, first, second) => {
      expect(await share(first, second)).toEqual([
        "a 1,2",
        "a 3,4",
        "b 1,2",
        "b 3,4",
      ]);
    });
  });

  describe("confirmed cursor", () => {
    it("never raises the cursor past the manager's", async () => {
      let confirmed = 2;
      const { queue, cursor, delivered } = harness({
        confirmedThrough: () => confirmed,
        index: [op(1), op(2), op(3), op(4)],
      });

      await queue.live([op(1), op(2), op(3)]);
      expect(delivered).toEqual([[1, 2, 3]]);
      expect(cursor.lastOrdinal).toBe(2);

      await queue.advance(10);
      expect(cursor.lastOrdinal).toBe(2);

      await queue.backfill();
      expect(cursor.lastOrdinal).toBe(2);

      confirmed = 4;
      await queue.advance(4);
      expect(cursor.lastOrdinal).toBe(4);
    });
  });

  describe("ordering", () => {
    it("should deliver tasks in the order they were enqueued", async () => {
      const gate = deferred();
      let calls = 0;
      const { queue, delivered } = harness({
        onOperations: async () => {
          if (calls++ === 0) await gate.promise;
        },
      });

      const first = queue.live([op(4)]);
      await Promise.resolve();
      const rest = [queue.live([op(3)]), queue.live([op(1)])];
      gate.resolve();
      await Promise.all([first, ...rest]);

      expect(delivered).toEqual([[4], [3, 1]]);
    });

    it("should cap a merged call at the page size", async () => {
      const { queue, delivered } = harness();

      const ops = Array.from({ length: MAX_MERGED_OPERATIONS + 1 }, (_, i) =>
        op(i + 1),
      );
      await Promise.all(ops.map((o) => queue.live([o])));

      expect(delivered.map((call) => call.length)).toEqual([
        MAX_MERGED_OPERATIONS,
        1,
      ]);
    });

    it("should merge queued live batches into one call, in order", async () => {
      const { queue, delivered, processor } = harness();

      await Promise.all([
        queue.live([op(3)]),
        queue.live([op(1), op(2)]),
        queue.advance(9),
        queue.live([op(5)]),
      ]);

      expect(processor.onOperations).toHaveBeenCalledTimes(1);
      expect(delivered).toEqual([[3, 1, 2, 5]]);
    });

    it("should run one onOperations call at a time", async () => {
      let inFlight = 0;
      let maxInFlight = 0;
      let entered = deferred();
      const { queue, processor } = harness({
        onOperations: async () => {
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          entered.resolve();
          await new Promise((r) => setTimeout(r, 1));
          inFlight--;
        },
      });

      // Each batch is enqueued while the previous call is in flight.
      const lives: Promise<void>[] = [];
      for (const n of [1, 2, 3]) {
        entered = deferred();
        lives.push(queue.live([op(n)]));
        await entered.promise;
      }
      await Promise.all(lives);

      expect(processor.onOperations).toHaveBeenCalledTimes(3);
      expect(maxInFlight).toBe(1);
    });

    it("should not call the processor on the enqueuing caller's stack", () => {
      const { queue, processor } = harness();

      void queue.live([op(1)]);

      expect(processor.onOperations).not.toHaveBeenCalled();
    });

    it("should raise the cursor to the highest delivered ordinal and persist it", async () => {
      const { queue, cursor, persisted } = harness();

      await queue.live([op(2), op(5)]);
      await queue.live([op(3)]);

      expect(cursor.lastOrdinal).toBe(5);
      expect(persisted.map((p) => p.lastOrdinal)).toEqual([5]);
    });

    it("should coalesce advances that have not started", async () => {
      const gate = deferred();
      const { queue, cursor, persisted } = harness({
        onOperations: () => gate.promise,
      });

      const busy = queue.live([op(1)]);
      const advances = [queue.advance(4), queue.advance(9), queue.advance(6)];
      gate.resolve();
      await Promise.all([busy, ...advances]);

      expect(cursor.lastOrdinal).toBe(9);
      expect(persisted.map((p) => p.lastOrdinal)).toEqual([9]);
    });
  });

  describe("failure", () => {
    it("should mark errored and park the cursor below the failed batch", async () => {
      const { queue, cursor, persisted } = harness({
        lastOrdinal: 10,
        onOperations: (ops) =>
          ops.some((o) => o.context.ordinal === 4)
            ? Promise.reject(new Error("boom"))
            : Promise.resolve(),
      });

      await queue.live([op(4), op(6)]);

      expect(cursor.status).toBe("errored");
      expect(cursor.lastError).toBe("boom");
      expect(cursor.lastOrdinal).toBe(3);
      expect(persisted.at(-1)).toMatchObject({
        lastOrdinal: 3,
        status: "errored",
      });
    });

    it("should skip deliveries while errored and keep parking the cursor", async () => {
      let fail = true;
      const { queue, cursor, processor } = harness({
        lastOrdinal: 10,
        onOperations: () =>
          fail ? Promise.reject(new Error("boom")) : Promise.resolve(),
      });

      await queue.live([op(8)]);
      fail = false;
      await queue.live([op(12)]);
      await queue.live([op(5)]);

      expect(processor.onOperations).toHaveBeenCalledTimes(1);
      expect(cursor.lastOrdinal).toBe(4);
    });

    it("should not advance an errored cursor", async () => {
      const { queue, cursor } = harness({
        onOperations: () => Promise.reject(new Error("boom")),
      });

      await queue.live([op(3)]);
      await queue.advance(20);

      expect(cursor.lastOrdinal).toBe(0);
    });

    it("should keep running when persisting the cursor rejects", async () => {
      const delivered: number[] = [];
      const cursor: ProcessorCursorState = {
        lastOrdinal: 0,
        status: "active",
        lastError: undefined,
        lastErrorTimestamp: undefined,
      };
      const queue = new ProcessorQueue({
        processorId: "p",
        processor: {
          onOperations: (ops) => {
            delivered.push(...ordinals(ops));
            return Promise.resolve();
          },
          onDisconnect: () => Promise.resolve(),
        },
        filter: {},
        cursor,
        progress: { runFrom: 0, phase: "live" },
        floor: 0,
        stats: ProcessorStats.disabled("p"),
        readSince: pagedIndex([]),
        routedThrough: () => Number.MAX_SAFE_INTEGER,
        confirmedThrough: () => Number.MAX_SAFE_INTEGER,
        persist: () => Promise.reject(new Error("db down")),
        purged: () => Promise.resolve(new Set()),
        logger: createMockLogger(),
      });

      await queue.live([op(1)]);
      await queue.live([op(2)]);

      expect(delivered).toEqual([1, 2]);
      expect(cursor.lastOrdinal).toBe(2);
    });
  });

  describe("retry", () => {
    it("should replay from the parked cursor", async () => {
      const index = [op(1), op(2), op(3), op(4)];
      let fail = true;
      const { queue, cursor, delivered } = harness({
        lastOrdinal: 4,
        index,
        onOperations: () =>
          fail ? Promise.reject(new Error("boom")) : Promise.resolve(),
      });

      await queue.live([op(2)]);
      expect(cursor.lastOrdinal).toBe(1);

      fail = false;
      await queue.retry();

      expect(cursor.status).toBe("active");
      expect(cursor.lastError).toBeUndefined();
      expect(delivered).toEqual([[2, 3, 4]]);
      expect(cursor.lastOrdinal).toBe(4);
    });

    it("should no-op on an active processor", async () => {
      const { queue, processor } = harness({ index: [op(1)] });

      await queue.retry();

      expect(processor.onOperations).not.toHaveBeenCalled();
    });

    it("should run after a failure queued ahead of it", async () => {
      let fail = true;
      const { queue, cursor, delivered } = harness({
        index: [op(1), op(2)],
        onOperations: () => {
          if (fail) {
            fail = false;
            return Promise.reject(new Error("boom"));
          }
          return Promise.resolve();
        },
      });

      const failing = queue.live([op(1)]);
      const retry = queue.retry();
      await Promise.all([failing, retry]);

      expect(cursor.status).toBe("active");
      expect(delivered).toEqual([[1, 2]]);
    });
  });

  describe("backfill pages", () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => op(i + 1));

    it("runs its between-pages step after every page but the last", async () => {
      const betweenPages = vi.fn(() => Promise.resolve());
      const { queue, delivered } = harness({
        readSince: pagedIndex(many(250), 100),
        betweenPages,
      });

      await queue.backfill();

      expect(delivered.map((batch) => batch.length)).toEqual([100, 100, 50]);
      expect(betweenPages).toHaveBeenCalledTimes(2);
    });

    it("lets a timer run in the middle of a backfill by default", async () => {
      const events: string[] = [];
      const { queue } = harness({
        readSince: pagedIndex(many(300), 100),
        onOperations: (ops) => {
          events.push(`page ${ops[0]!.context.ordinal}`);
          // Armed once the backfill runs, so it can only fire if a page gives way.
          if (events.length === 1) {
            setTimeout(() => events.push("timer"), 0);
            // Past the timer's 1 ms, so it is due at the next turn.
            const due = Date.now() + 2;
            while (Date.now() < due);
          }
          return Promise.resolve();
        },
      });

      await queue.backfill();

      expect(events).toContain("timer");
      expect(events.at(-1)).not.toBe("timer");
    });

    it("waits for a free backfill slot shared with other queues", async () => {
      const slots = new BackfillSlots(1);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const first = harness({
        index: [op(1)],
        backfillSlots: slots,
        onOperations: () => held,
      });
      const second = harness({ index: [op(1)], backfillSlots: slots });

      const firstDone = first.queue.backfill();
      const secondDone = second.queue.backfill();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(second.processor.onOperations).not.toHaveBeenCalled();

      release();
      await firstDone;
      await secondDone;
      expect(second.delivered).toEqual([[1]]);
    });
  });

  describe("catch-up priority", () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => op(i + 1));

    // Honours the limit each read asks for, as getSinceOrdinal does.
    function limitedIndex(index: OperationWithContext[], reads: number[]) {
      return (ordinal: number, limit: number) => {
        reads.push(limit);
        const after = index.filter((o) => o.context.ordinal > ordinal);
        const results = after.slice(0, limit);
        return Promise.resolve<PagedResults<OperationWithContext>>({
          results,
          options: { cursor: "", limit },
          next:
            after.length > limit
              ? () => Promise.reject(new Error("next() is not used"))
              : undefined,
        });
      };
    }

    function paced(priority: CatchUpPriority) {
      return {
        backfillSlots: priority.slots,
        pageSize: () => priority.pageSize(),
        betweenPages: (closing: AbortSignal) => priority.betweenPages(closing),
      };
    }

    it("reads each page with the page size current at that page", async () => {
      const priority = new CatchUpPriority({ mode: "fixed", level: 1 });
      const reads: number[] = [];
      let pages = 0;
      const { queue, delivered, cursor } = harness({
        readSince: limitedIndex(many(1200), reads),
        ...paced(priority),
        onOperations: () => {
          if (++pages === 1) priority.set({ mode: "fixed", level: 6 });
          return Promise.resolve();
        },
      });

      await queue.backfill();

      expect(reads).toEqual([100, 1000, 1000]);
      expect(delivered.map((batch) => batch.length)).toEqual([100, 1000, 100]);
      expect(cursor.lastOrdinal).toBe(1200);
    });

    it("never starts a scan at level 0, and starts it once the level rises", async () => {
      const priority = new CatchUpPriority({ mode: "fixed", level: 0 });
      const { queue, delivered } = harness({
        index: many(3),
        ...paced(priority),
      });

      const done = queue.backfill();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(delivered).toEqual([]);

      priority.set({ mode: "fixed", level: 4 });
      await done;
      expect(delivered).toEqual([[1, 2, 3]]);
    });

    it("stops a running scan after its page at level 0, holding its slot", async () => {
      const priority = new CatchUpPriority({ mode: "fixed", level: 1 });
      const reads: number[] = [];
      const { queue, delivered, cursor } = harness({
        readSince: limitedIndex(many(250), reads),
        ...paced(priority),
        onOperations: () => {
          if (delivered.length === 0) priority.set({ mode: "fixed", level: 0 });
          return Promise.resolve();
        },
      });

      const done = queue.backfill();
      await vi.waitFor(() => expect(delivered).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(delivered).toHaveLength(1);
      expect(cursor.lastOrdinal).toBe(100);
      expect(priority.slots.inUse).toBe(1);

      priority.set({ mode: "fixed", level: 2 });
      await done;
      expect(delivered.map((batch) => batch.length)).toEqual([100, 150]);
      expect(priority.slots.inUse).toBe(0);
    });

    it("keeps delivering live operations at level 0", async () => {
      const priority = new CatchUpPriority({ mode: "fixed", level: 0 });
      const { queue, delivered } = harness({ ...paced(priority) });

      await queue.live([op(1), op(2)]);

      expect(delivered).toEqual([[1, 2]]);
    });

    // Three scans of `count` each, all inside their first page's delivery.
    async function threeScansMidPage(priority: CatchUpPriority, count: number) {
      const gate = deferred();
      let entered = 0;
      const scans = [0, 1, 2].map(() => {
        const scan = harness({
          readSince: limitedIndex(many(count), []),
          ...paced(priority),
          onOperations: async () => {
            if (scan.delivered.length > 0) return;
            entered++;
            await gate.promise;
          },
        });
        return scan;
      });
      const done = scans.map((scan) => scan.queue.backfill());
      await vi.waitFor(() => expect(entered).toBe(3));
      return { scans, done, release: () => gate.resolve() };
    }

    it("takes slots back from running scans when the level drops", async () => {
      const priority = new CatchUpPriority({ mode: "fixed", level: 4 });
      const { scans, done, release } = await threeScansMidPage(priority, 2000);

      priority.set({ mode: "fixed", level: 1 });
      release();
      await vi.waitFor(() => expect(priority.slots.waiters).toBe(2));
      expect(priority.slots.inUse).toBe(1);
      const pagesAt = () => scans.map((scan) => scan.delivered.length);
      const before = pagesAt();
      await vi.waitFor(() =>
        expect(pagesAt().reduce((a, b) => a + b)).toBeGreaterThanOrEqual(
          before.reduce((a, b) => a + b) + 3,
        ),
      );
      const moved = pagesAt().filter((pages, i) => pages > before[i]!);
      expect(moved).toHaveLength(1);

      priority.set({ mode: "fixed", level: 7 });
      await Promise.all(done);
      for (const scan of scans) expect(scan.cursor.lastOrdinal).toBe(2000);
      expect(priority.slots.inUse).toBe(0);
    });

    it("resumes one scan of three when level 0 rises to 1", async () => {
      const priority = new CatchUpPriority({ mode: "fixed", level: 4 });
      const { scans, done, release } = await threeScansMidPage(priority, 1000);

      priority.set({ mode: "fixed", level: 0 });
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(scans.map((scan) => scan.delivered.length)).toEqual([1, 1, 1]);
      expect(priority.slots.inUse).toBe(3);

      priority.set({ mode: "fixed", level: 1 });
      await vi.waitFor(() => expect(priority.slots.waiters).toBe(2));
      expect(priority.slots.inUse).toBe(1);

      priority.set({ mode: "fixed", level: 7 });
      await Promise.all(done);
      for (const scan of scans) expect(scan.cursor.lastOrdinal).toBe(1000);
    });

    it("reads no further page once closed during the pause", async () => {
      const reads: number[] = [];
      let close!: () => void;
      const { queue, delivered } = harness({
        readSince: limitedIndex(many(300), reads),
        pageSize: () => 100,
        betweenPages: () => {
          close();
          return Promise.resolve();
        },
      });
      close = () => void queue.close();

      await queue.backfill();

      expect(reads).toEqual([100]);
      expect(delivered).toEqual([Array.from({ length: 100 }, (_, i) => i + 1)]);
    });

    it("lets a closing queue leave a level-0 wait", async () => {
      const priority = new CatchUpPriority({ mode: "fixed", level: 0 });
      const { queue, delivered } = harness({
        index: many(2),
        ...paced(priority),
      });

      const done = queue.backfill();
      await queue.close();
      await done;

      expect(delivered).toEqual([]);
      expect(priority.slots.waiters).toBe(0);
    });
  });

  describe("rewind", () => {
    const open = () => Promise.resolve();

    it("should replay every matching operation above the ordinal", async () => {
      const index = [op(1), op(2), op(3), op(4)];
      const { queue, cursor, delivered, persisted } = harness({
        lastOrdinal: 4,
        index,
      });

      await queue.rewind(1, open);

      expect(delivered).toEqual([[2, 3, 4]]);
      expect(cursor.lastOrdinal).toBe(4);
      expect(persisted[0]?.lastOrdinal).toBe(1);
    });

    it("should clear an error and resume the processor", async () => {
      let fail = true;
      const { queue, cursor, delivered } = harness({
        index: [op(1), op(2)],
        onOperations: () =>
          fail ? Promise.reject(new Error("boom")) : Promise.resolve(),
      });
      await queue.live([op(1)]);
      expect(cursor.status).toBe("errored");

      fail = false;
      await queue.rewind(0, open);

      expect(cursor.status).toBe("active");
      expect(cursor.lastError).toBeUndefined();
      expect(delivered).toEqual([[1, 2]]);
    });

    it("should refuse an ordinal below the floor or above the cursor", async () => {
      const { queue, cursor, processor } = harness({
        lastOrdinal: 4,
        floor: 2,
        index: [op(1), op(2), op(3), op(4)],
      });

      await expect(queue.rewind(1, open)).rejects.toThrow(
        "can replay from ordinal 2 to 4, not 1",
      );
      await expect(queue.rewind(5, open)).rejects.toThrow(
        "can replay from ordinal 2 to 4, not 5",
      );

      expect(processor.onOperations).not.toHaveBeenCalled();
      expect(cursor.lastOrdinal).toBe(4);
    });

    it("should not move before its gate opens, and report the gate's error", async () => {
      let fail!: (error: Error) => void;
      const gate = new Promise<void>((_, reject) => (fail = reject));
      const { queue, cursor, processor } = harness({
        lastOrdinal: 2,
        index: [op(1), op(2)],
      });

      const rewound = queue.rewind(0, () => gate);
      await Promise.resolve();
      expect(cursor.lastOrdinal).toBe(2);

      fail(new Error("clear failed"));
      await expect(rewound).rejects.toThrow("clear failed");
      expect(cursor.lastOrdinal).toBe(2);
      expect(processor.onOperations).not.toHaveBeenCalled();
    });

    it("should reject once closed", async () => {
      const { queue } = harness();
      await queue.close();

      await expect(queue.rewind(0, open)).rejects.toThrow("is closed");
    });
  });

  describe("backfill", () => {
    it("should page from the cursor and advance per page", async () => {
      const index = [1, 2, 3, 4, 5].map((n) => op(n));
      const { queue, cursor, delivered, persisted } = harness({
        lastOrdinal: 1,
        readSince: pagedIndex(index, 2),
      });

      await queue.backfill();

      expect(delivered).toEqual([
        [2, 3],
        [4, 5],
      ]);
      expect(cursor.lastOrdinal).toBe(5);
      expect(persisted.map((p) => p.lastOrdinal)).toEqual([3, 5]);
    });

    it("should advance past a page with nothing matching the filter", async () => {
      const index = [op(1, "a"), op(2, "b"), op(3, "a")];
      const { queue, cursor, delivered } = harness({
        index,
        filter: { documentId: ["a"] },
      });

      await queue.backfill();

      expect(delivered).toEqual([[1, 3]]);
      expect(cursor.lastOrdinal).toBe(3);
    });

    it("should mark errored when a page read rejects and still run queued lives", async () => {
      const { queue, cursor, delivered, processor } = harness({
        lastOrdinal: 5,
        readSince: () => Promise.reject(new Error("read failed")),
      });

      const backfill = queue.backfill();
      const live = queue.live([op(8)]);
      await Promise.all([backfill, live]);

      expect(cursor.status).toBe("errored");
      expect(cursor.lastError).toBe("read failed");
      expect(processor.onOperations).not.toHaveBeenCalled();
      expect(delivered).toEqual([]);
      // The queued live parked below itself, so a retry replays it.
      expect(cursor.lastOrdinal).toBe(5);
    });

    it("should mark errored when a later page read rejects", async () => {
      const index = [1, 2, 3].map((n) => op(n));
      const read = pagedIndex(index, 2);
      const { queue, cursor, delivered } = harness({
        readSince: (ordinal) =>
          ordinal === 0
            ? read(ordinal)
            : Promise.reject(new Error("page 2 failed")),
      });

      await queue.backfill();

      expect(delivered).toEqual([[1, 2]]);
      expect(cursor.status).toBe("errored");
      expect(cursor.lastOrdinal).toBe(2);
    });

    it("should not deliver at or below the floor", async () => {
      const { queue, delivered } = harness({
        lastOrdinal: 0,
        floor: 3,
        index: [1, 2, 3, 4].map((n) => op(n)),
      });

      await queue.backfill();
      await queue.live([op(2)]);

      expect(delivered).toEqual([[4]]);
    });
  });

  describe("overlap", () => {
    it("should drop live ops a backfill already delivered", async () => {
      const gate = deferred();
      let calls = 0;
      const { queue, delivered } = harness({
        index: [op(1), op(2), op(3)],
        onOperations: async () => {
          if (calls++ === 0) await gate.promise;
        },
      });

      const backfill = queue.backfill();
      const live = queue.live([op(3), op(4)]);
      gate.resolve();
      await Promise.all([backfill, live, queue.advance(0)]);

      expect(delivered).toEqual([[1, 2, 3], [4]]);
    });

    it("should deliver a lower ordinal that arrives after a higher one", async () => {
      const gate = deferred();
      let calls = 0;
      const { queue, delivered } = harness({
        index: [op(1), op(3)],
        onOperations: async () => {
          if (calls++ === 0) await gate.promise;
        },
      });

      const backfill = queue.backfill();
      const lives = [queue.live([op(3)]), queue.live([op(2)])];
      gate.resolve();
      await Promise.all([backfill, ...lives, queue.advance(0)]);

      expect(delivered).toEqual([[1, 3], [2]]);
    });

    it("should deliver a live op the backfill never saw", async () => {
      // Postgres visibility gap: 150 commits after the page that held 200.
      const gate = deferred();
      let calls = 0;
      const { queue, delivered, cursor } = harness({
        index: [op(100), op(200)],
        onOperations: async () => {
          if (calls++ === 0) await gate.promise;
        },
      });

      const backfill = queue.backfill();
      const live = queue.live([op(150)]);
      gate.resolve();
      await Promise.all([backfill, live, queue.advance(0)]);

      expect(delivered).toEqual([[100, 200], [150]]);
      expect(cursor.lastOrdinal).toBe(200);
    });

    it("should not hold a live caller behind a backfill", async () => {
      const gate = deferred();
      let calls = 0;
      const { queue, delivered } = harness({
        index: [op(1)],
        onOperations: async () => {
          if (calls++ === 0) await gate.promise;
        },
      });

      const backfill = queue.backfill();
      await queue.live([op(2)]);
      expect(delivered).toEqual([]);

      gate.resolve();
      await Promise.all([backfill, queue.advance(0)]);
      expect(delivered).toEqual([[1], [2]]);
    });

    it("should drop a live op the backfill delivered before routing reached it", async () => {
      const { queue, delivered } = harness({
        index: [op(1), op(2)],
        routedThrough: () => 1,
      });

      await queue.backfill();
      await queue.live([op(2)]);
      await queue.live([op(2)]);

      expect(delivered).toEqual([[1, 2], [2]]);
    });

    it("should deliver again a routed op that queues after the backfill", async () => {
      const { queue, delivered } = harness({ index: [op(1)] });

      await queue.backfill();
      await queue.live([op(1)]);

      expect(delivered).toEqual([[1], [1]]);
    });
  });

  describe("close", () => {
    it("should disconnect after queued deliveries and ignore later enqueues", async () => {
      const gate = deferred();
      const events: string[] = [];
      const { queue, processor } = harness({
        onOperations: async (ops) => {
          await gate.promise;
          events.push(`ops:${ordinals(ops).join(",")}`);
        },
        onDisconnect: () => {
          events.push("disconnect");
          return Promise.resolve();
        },
      });

      const first = queue.live([op(1)]);
      const second = queue.live([op(2)]);
      const closed = queue.close();
      const late = queue.live([op(3)]);
      gate.resolve();
      await Promise.all([first, second, closed, late]);

      expect(events).toEqual(["ops:1,2", "disconnect"]);
      expect(processor.onDisconnect).toHaveBeenCalledTimes(1);
      expect(queue.isClosed).toBe(true);
    });

    it("should stop persisting the cursor once closed", async () => {
      const gate = deferred();
      const { queue, persisted } = harness({
        onOperations: () => gate.promise,
      });

      const delivery = queue.live([op(1)]);
      const closed = queue.close();
      gate.resolve();
      await Promise.all([delivery, closed]);

      expect(persisted).toEqual([]);
    });

    it("should resolve retry on a closed queue without delivering", async () => {
      const { queue, processor } = harness({ index: [op(1)] });

      await queue.close();
      await queue.retry();

      expect(processor.onOperations).not.toHaveBeenCalled();
    });
  });

  describe("erase", () => {
    const deletionOp = (ordinal: number) => {
      const deletion = op(ordinal, "drive");
      deletion.operation.action.type = "DELETE_DOCUMENT";
      return deletion;
    };

    it("delivers the share and then the deletion", async () => {
      const { queue, delivered } = harness();

      const erased = await queue.erase([op(1), op(2)], deletionOp(3), {
        purged: Promise.resolve(new Set()),
      });

      expect(erased).toBe(true);
      expect(delivered).toEqual([[1, 2, 3]]);
    });

    it("delivers only the deletion to an errored cursor, below its floor", async () => {
      const { queue, cursor, delivered } = harness({ floor: 10 });
      cursor.status = "errored";

      const erased = await queue.erase([op(11)], deletionOp(5), {
        purged: Promise.resolve(new Set()),
      });

      expect(erased).toBe(true);
      expect(delivered).toEqual([[5]]);
    });

    it("does not redeliver a deletion a backfill ahead of it delivered", async () => {
      const deletion = deletionOp(2);
      const { queue, delivered } = harness({ index: [op(1), deletion] });

      void queue.backfill();
      const erased = await queue.erase([op(1)], deletion, {
        purged: Promise.resolve(new Set()),
      });

      expect(erased).toBe(true);
      expect(delivered).toEqual([[1, 2]]);
    });

    it("still delivers the deletion when the share's tombstones are unread", async () => {
      const { queue, delivered } = harness();
      const purged = Promise.reject<ReadonlySet<string>>(new Error("down"));
      purged.catch(() => undefined);

      const erased = await queue.erase([op(1)], deletionOp(2), { purged });

      expect(erased).toBe(true);
      expect(delivered).toEqual([[2]]);
    });

    it("reports a deletion the processor threw on", async () => {
      const { queue, cursor } = harness({
        onOperations: () => Promise.reject(new Error("down")),
      });

      const erased = await queue.erase([], deletionOp(1), {
        purged: Promise.resolve(new Set()),
      });

      expect(erased).toBe(false);
      expect(cursor.status).toBe("errored");
    });
  });

  describe("tombstones", () => {
    const tombstoned = (...ids: string[]) =>
      Promise.resolve<ReadonlySet<string>>(new Set(ids));

    it("drops a routed batch's operations of a purged id but not its marker", async () => {
      const { queue, cursor, delivered } = harness();

      await queue.live(
        [op(1, "gone"), op(2, "kept"), op(3, "gone"), markerOp(4, "gone")],
        { purged: tombstoned("gone") },
      );

      expect(delivered).toEqual([[2, 4]]);
      expect(cursor.lastOrdinal).toBe(4);
    });

    it("raises the cursor past a routed batch whose every operation is purged", async () => {
      const { queue, cursor, processor } = harness();

      await queue.live([op(1, "gone"), op(2, "gone")], {
        purged: tombstoned("gone"),
      });

      expect(processor.onOperations).not.toHaveBeenCalled();
      expect(cursor.lastOrdinal).toBe(2);
    });

    it("delivers a kept ordinal of a purged id", async () => {
      const { queue, delivered } = harness();

      await queue.live([op(1, "gone"), op(2, "gone")], {
        purged: tombstoned("gone"),
        keep: new Set([2]),
      });

      expect(delivered).toEqual([[2]]);
    });

    it("retries a failed routed lookup and delivers once it answers", async () => {
      let failures = 2;
      const { queue, cursor, delivered } = harness({
        lastOrdinal: 4,
        purged: (ids) =>
          failures-- > 0
            ? Promise.reject(new Error("down"))
            : Promise.resolve(new Set(ids.filter((id) => id === "gone"))),
      });
      const purged = Promise.reject<ReadonlySet<string>>(new Error("down"));
      purged.catch(() => undefined);

      await queue.live([op(5), op(6, "gone")], { purged });

      expect(delivered).toEqual([[5]]);
      expect(cursor).toMatchObject({ status: "active", lastOrdinal: 6 });
    });

    it("stops retrying a failed routed lookup once closed", async () => {
      const { queue, cursor, processor } = harness({
        lastOrdinal: 4,
        purged: () => Promise.reject(new Error("down")),
      });
      const purged = Promise.reject<ReadonlySet<string>>(new Error("down"));
      purged.catch(() => undefined);

      const live = queue.live([op(5)], { purged });
      await queue.close();
      await live;

      expect(processor.onOperations).not.toHaveBeenCalled();
      expect(cursor).toMatchObject({ status: "active", lastOrdinal: 4 });
      expect(processor.onDisconnect).toHaveBeenCalled();
    });

    it("parks an active cursor once the lookup's retries run out, then resumes", async () => {
      const state = { failing: true, lookups: 0 };
      const { queue, cursor, delivered } = harness({
        lastOrdinal: 4,
        index: [op(5), op(6), op(7)],
        lookupRetryMs: 20,
        lookupRetries: 2,
        purged: () => {
          state.lookups++;
          return state.failing
            ? Promise.reject(new Error("down"))
            : Promise.resolve(new Set());
        },
      });
      const failed = () => {
        const purged = Promise.reject<ReadonlySet<string>>(new Error("down"));
        purged.catch(() => undefined);
        return { purged };
      };

      const first = queue.live([op(5)], failed());
      // Queued during the retries, so it runs parked.
      await vi.waitFor(() => expect(state.lookups).toBeGreaterThan(0), {
        interval: 1,
      });
      void queue.advance(7);
      await first;
      expect(cursor).toMatchObject({ status: "active", lastError: "down" });
      // Later batches neither wait on it nor move its cursor.
      await queue.live([op(6)], failed());
      await vi.waitFor(() => expect(state.lookups).toBeGreaterThan(4));
      expect(cursor.lastOrdinal).toBe(4);
      expect(delivered).toEqual([]);

      state.failing = false;
      await vi.waitFor(() => expect(cursor.lastOrdinal).toBe(7));
      expect(delivered.flat()).toEqual([5, 6, 7]);
      expect(cursor).toMatchObject({ status: "active", lastError: undefined });
    });

    it("parks a backfill whose lookup keeps failing, and stops once closed", async () => {
      const { queue, cursor, processor } = harness({
        index: [op(1), op(2)],
        lookupRetries: 1,
        purged: () => Promise.reject(new Error("down")),
      });

      await queue.backfill();
      expect(cursor).toMatchObject({
        status: "active",
        lastOrdinal: 0,
        lastError: "down",
      });
      await queue.close();

      expect(processor.onOperations).not.toHaveBeenCalled();
      expect(processor.onDisconnect).toHaveBeenCalled();
    });

    it("checks a backfill page after reading it", async () => {
      const index = [
        op(1, "gone"),
        op(2, "kept"),
        op(3, "gone"),
        markerOp(4, "gone"),
      ];
      const tombstones = new Set<string>();
      const read = pagedIndex(index);
      const lookups: string[][] = [];
      const { queue, cursor, delivered } = harness({
        readSince: async (ordinal) => {
          const page = await read(ordinal);
          // The purge commits between the read and the delivery.
          tombstones.add("gone");
          return page;
        },
        purged: (ids) => {
          lookups.push([...ids].sort());
          return Promise.resolve(
            new Set(ids.filter((id) => tombstones.has(id))),
          );
        },
      });

      await queue.backfill();

      expect(delivered).toEqual([[2, 4]]);
      expect(lookups).toEqual([["gone", "kept"]]);
      expect(cursor.lastOrdinal).toBe(4);
    });

    it("retries a backfill's failed lookup before delivering the page", async () => {
      let failures = 1;
      const { queue, cursor, delivered } = harness({
        index: [op(1), op(2)],
        purged: () =>
          failures-- > 0
            ? Promise.reject(new Error("down"))
            : Promise.resolve(new Set()),
      });

      await queue.backfill();

      expect(delivered).toEqual([[1, 2]]);
      expect(cursor).toMatchObject({ status: "active", lastOrdinal: 2 });
    });
  });

  describe("progress", () => {
    it("keeps the run start where a backfill began while the cursor climbs", async () => {
      const index = [1, 2, 3, 4, 5, 6].map((n) => op(n));
      const gate = deferred();
      let calls = 0;
      const { queue, cursor, progress } = harness({
        lastOrdinal: 2,
        readSince: pagedIndex(index, 2),
        onOperations: () => (++calls === 2 ? gate.promise : Promise.resolve()),
      });
      expect(progress).toEqual({ runFrom: 2, phase: "live" });

      const done = queue.backfill();
      expect(progress.phase).toBe("catching-up");

      await vi.waitFor(() => expect(calls).toBe(2));
      expect(cursor.lastOrdinal).toBe(4);
      expect(progress).toEqual({ runFrom: 2, phase: "catching-up" });

      gate.resolve();
      await done;
      expect(cursor.lastOrdinal).toBe(6);
      expect(progress).toEqual({ runFrom: 6, phase: "live" });
    });

    it("follows the cursor while live", async () => {
      const { queue, progress } = harness();

      await queue.live([op(1), op(2)]);
      await queue.advance(5);

      expect(progress).toEqual({ runFrom: 5, phase: "live" });
    });

    it("starts a rewind's run at its ordinal", async () => {
      const index = [1, 2, 3, 4].map((n) => op(n));
      const gate = deferred();
      const runs: number[] = [];
      const { queue, progress } = harness({
        lastOrdinal: 4,
        index,
        onOperations: () => {
          runs.push(progress.runFrom);
          return gate.promise;
        },
      });

      const rewound = queue.rewind(1, () => Promise.resolve());
      await vi.waitFor(() => expect(runs).toEqual([1]));
      expect(progress.phase).toBe("catching-up");

      gate.resolve();
      await rewound;
      expect(progress).toEqual({ runFrom: 4, phase: "live" });
    });

    it("reads errored after a failure until a retry replays", async () => {
      let fail = true;
      const { queue, cursor, progress } = harness({
        index: [op(1), op(2)],
        onOperations: () =>
          fail ? Promise.reject(new Error("boom")) : Promise.resolve(),
      });

      await queue.backfill();
      expect(cursor.status).toBe("errored");
      expect(progress).toEqual({ runFrom: 0, phase: "errored" });

      fail = false;
      const retried = queue.retry();
      expect(progress.phase).toBe("errored");
      await retried;
      expect(progress).toEqual({ runFrom: 2, phase: "live" });
    });
  });
});

describe("ProcessorQueue timing", () => {
  function timed() {
    let time = 1_000;
    const settings = new ProcessorTimingSettings({
      level: "basic",
      now: () => time,
      utcNow: () => time,
    });
    const stats = new ProcessorStats(settings, {
      processorId: "p",
      name: "Index",
      driveLabel: "files",
      factoryId: "f",
      driveId: "d",
    });
    const slow = async <T>(ms: number, value: T): Promise<T> => {
      await Promise.resolve();
      time += ms;
      return value;
    };
    return { stats, slow, settings };
  }

  it("puts a replay page's awaits in their counters and advances the run", async () => {
    const { stats, slow } = timed();
    const index = [op(1), op(2)];
    const { queue } = harness({
      stats,
      index,
      readSince: async (ordinal) => slow(40, await pagedIndex(index)(ordinal)),
      purged: () => slow(5, new Set<string>()),
      onOperations: () => slow(7, undefined),
    });

    await queue.backfill();

    const timing = stats.snapshot()!;
    expect(timing.total.replay).toMatchObject({
      batches: 1,
      opsDelivered: 2,
      opsScanned: 2,
      opsMatched: 2,
      pages: 1,
      handlerMs: 7,
      lookupMs: 5,
      readMs: 40,
    });
    expect(timing.total.live.batches).toBe(0);
    expect(timing.total.ordinalsAdvanced).toBe(2);
    expect(timing.currentRun).toBeNull();
    expect(timing.lastRun).toMatchObject({ ordinals: 2, opsDelivered: 2 });
  });

  it("counts a live batch on the live path", async () => {
    const { stats, slow } = timed();
    const { queue } = harness({
      stats,
      onOperations: () => slow(3, undefined),
    });

    await queue.live([op(1), op(2)], {
      purged: slow(2, new Set<string>()),
    });

    const { live, replay } = stats.snapshot()!.total;
    expect(live).toMatchObject({
      batches: 1,
      opsDelivered: 2,
      opsScanned: 2,
      handlerMs: 3,
    });
    expect(replay.batches).toBe(0);
  });

  it("counts an erase as live", async () => {
    const { stats } = timed();
    const { queue } = harness({ stats });

    await queue.erase([op(1)], op(2), {
      purged: Promise.resolve(new Set<string>()),
    });

    expect(stats.snapshot()!.total.live).toMatchObject({
      batches: 1,
      opsDelivered: 2,
    });
  });

  it("counts handler and read failures as errors", async () => {
    const failing = timed();
    const handler = harness({
      stats: failing.stats,
      onOperations: () => Promise.reject(new Error("boom")),
    });
    await handler.queue.live([op(1)]);
    expect(failing.stats.snapshot()!.total.live.errors).toBe(1);

    const unreadable = timed();
    const read = harness({
      stats: unreadable.stats,
      readSince: () => Promise.reject(new Error("no store")),
    });
    await read.queue.backfill();
    expect(unreadable.stats.snapshot()!.total.replay.errors).toBe(1);
  });

  it("keeps slot waits and pauses out of busy time", async () => {
    const { stats, slow } = timed();
    const index = [op(1), op(2), op(3)];
    const { queue } = harness({
      stats,
      readSince: pagedIndex(index, 1),
      betweenPages: () => slow(9, undefined),
      backfillSlots: {
        acquire: () => slow(11, () => undefined),
        oversubscribed: () => false,
        quickWaiting: () => false,
      } as unknown as IBackfillSlots,
    });

    await queue.backfill();

    const { total } = stats.snapshot()!;
    expect(total.replay.slotWaitMs).toBe(11);
    expect(total.replay.pauseMs).toBe(18);
    expect(total.busyMs).toBe(0);
  });

  it("reports what waits on the queue", async () => {
    const { stats } = timed();
    const gate = deferred<void>();
    const { queue } = harness({ stats, onOperations: () => gate.promise });

    const first = queue.live([op(1)]);
    await Promise.resolve();
    await Promise.resolve();
    void queue.live([op(2), op(3)]);
    void queue.advance(9);

    expect(queue.depth).toEqual({ tasks: 2, ops: 2 });

    gate.resolve();
    await first;
    await queue.close();
    expect(queue.depth).toEqual({ tasks: 0, ops: 0 });
  });

  it("counts delivered operations by path whatever the level", async () => {
    const delivered = { live: 0, replay: 0 };
    const queue = new ProcessorQueue({
      processorId: "p",
      processor: {
        onOperations: () => Promise.resolve(),
        onDisconnect: () => Promise.resolve(),
      },
      filter: {},
      cursor: {
        lastOrdinal: 0,
        status: "active",
        lastError: undefined,
        lastErrorTimestamp: undefined,
      },
      progress: { runFrom: 0, phase: "live" },
      floor: 0,
      stats: ProcessorStats.disabled("p"),
      delivered,
      readSince: pagedIndex([op(1), op(2)]),
      routedThrough: () => Number.MAX_SAFE_INTEGER,
      confirmedThrough: () => Number.MAX_SAFE_INTEGER,
      persist: () => Promise.resolve(),
      purged: () => Promise.resolve(new Set()),
      logger: createMockLogger(),
    });

    await queue.backfill();
    await queue.live([op(3)]);

    expect(delivered).toEqual({ live: 1, replay: 2 });
    expect(queue.stats()).toMatchObject({
      processorId: "p",
      tasks: 0,
      bufferedLiveOps: 0,
      replaying: 0,
    });
  });

  it("records nothing while timing is off", async () => {
    const { stats, settings } = timed();
    settings.level = "off";
    const { queue } = harness({ stats, index: [op(1)] });

    await queue.backfill();

    settings.level = "basic";
    expect(stats.snapshot()!.total.replay.pages).toBe(0);
  });
});
