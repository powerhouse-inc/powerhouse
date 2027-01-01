import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexLimits } from "document-model";
import type { RoutingIndexOptions } from "../../src/index.js";
import { label, proof, route, source, type TestIndexHost } from "./host.js";
import { byDrive, byLabel, joined, revenue } from "./plans.js";

const pinned = { limit: 1, snapshot: true } as const;
const stale = { code: "INDEX_CURSOR_STALE" };
const limited = { code: "INDEX_LIMIT" };
const unavailable = { code: "INDEX_UNAVAILABLE" };
const denied = { code: "INDEX_DENIED" };
const missing = { code: "INDEX_CAPABILITY_MISSING" };

function restrict(owner: TestIndexHost, limits: Partial<IndexLimits>) {
  owner.entry = {
    ...owner.entry,
    limits: { ...owner.entry.limits, ...limits },
  };
}

function three(overrides?: Partial<RoutingIndexOptions>) {
  const host = route(byLabel, overrides);
  host.east.inputs = [label("ea", "A"), label("ec", "C")];
  host.west.inputs = [label("wb", "B")];
  return host;
}

afterEach(() => vi.useRealTimers());

describe("routed continuation retention", () => {
  it("publishes owner and host ceilings and applies them to the merged relation", async () => {
    const { read, east, west } = route(revenue, {
      maxCursors: 4,
      maxCursorBytes: 40_000,
    });
    restrict(east, {
      maxCursors: 8,
      maxPinnedSnapshots: 3,
      maxGroups: 1,
      keyBytes: 1024,
    });
    restrict(west, {
      maxPinnedSnapshots: 2,
      maxCursorBytes: 60_000,
      keyBytes: 2048,
      maxRows: 90,
    });
    const effective = {
      maxCursors: 4,
      maxPinnedSnapshots: 2,
      maxCursorBytes: 40_000,
      maxGroups: 1,
      keyBytes: 1024,
      maxRows: 90,
    };
    expect((await read.inspectIndexes()).entries[0].limits).toMatchObject(
      effective,
    );
    expect((await read.explainIndex(revenue, {})).limits).toMatchObject(
      effective,
    );
    east.inputs = [
      source(revenue, "ea", { currency: "EUR", tag: "A", amount: 100 }),
    ];
    west.inputs = [
      source(revenue, "wb", { currency: "USD", tag: "B", amount: 100 }),
    ];
    await expect(read.queryIndex(revenue)).rejects.toMatchObject(limited);
    west.inputs = [];
    expect((await read.queryIndex(revenue)).results).toHaveLength(1);
    expect(() => route(byLabel, { maxCursorBytes: -1 })).toThrow(TypeError);
  });

  it("counts sibling positions separately, charges one pin, and isolates other sessions", async () => {
    const { read, state, east, west } = three();
    restrict(west, {
      maxCursors: 3,
      maxPinnedSnapshots: 1,
      maxCursorBytes: 100_000,
    });
    east.retainedBytes = 60_000;
    const first = await read.queryIndex(byLabel, pinned);
    await expect(
      read.queryIndex(byLabel, { ...pinned, direction: "desc" }),
    ).rejects.toMatchObject(limited);
    const second = await first.next!();
    expect((await second.next!()).results[0].documentId).toBe("ec");
    expect(east.retention.size).toBe(1);
    await read.queryIndex(byLabel, { limit: 1 });
    const fresh = await read.queryIndex(byLabel, { limit: 2 });
    expect(fresh.nextCursor).toBeDefined();
    await expect(first.next!()).rejects.toMatchObject(stale);
    state.binding = "session-b";
    const other = await read.queryIndex(byLabel, pinned);
    expect((await other.next!()).results[0].documentId).toBe("wb");
    state.binding = "session-a";
    expect((await second.next!()).results[0].documentId).toBe("ec");
  });

  it.each([true, false])(
    "starts another walk after using a single routed host slot with snapshot=%s",
    async (snapshot) => {
      const { read, east, listeners } = three({ maxCursors: 1 });
      const options = { limit: 1, snapshot };
      const first = await read.queryIndex(byLabel, options);
      const second = await first.next!();
      expect((await second.next!()).next).toBeUndefined();
      expect((await read.queryIndex(byLabel, options)).results).toEqual(
        first.results,
      );
      await expect(second.next!()).rejects.toMatchObject(stale);
      expect(east.retention.size).toBe(1);
      expect(listeners.size).toBe(1);
    },
  );

  it("never evicts a different reader on host exhaustion", async () => {
    const { read, state, east, listeners } = three({ maxCursors: 1 });
    const first = await read.queryIndex(byLabel, { ...pinned, limit: 2 });
    state.binding = "session-b";
    await expect(read.queryIndex(byLabel, pinned)).rejects.toMatchObject(
      unavailable,
    );
    expect(east.retention.size).toBe(1);
    expect(listeners.size).toBe(1);
    state.binding = "session-a";
    expect((await first.next!()).results[0].documentId).toBe("ec");
  });

  it.each([false, true])(
    "walks a relation with one cursor and preserves failed retries with snapshot=%s",
    async (snapshot) => {
      const { read, east, west, listeners, notify } = three({ maxCursors: 1 });
      restrict(west, { maxCursorBytes: 50_000, maxCursors: 1 });
      const args = { limit: 1, snapshot };
      const first = await read.queryIndex(byLabel, args);
      const resume = { ...args, cursor: first.nextCursor };
      await expect(
        read.queryIndex(byLabel, {
          ...resume,
          consistencyToken: proof("p".repeat(30_000)),
        }),
      ).rejects.toMatchObject(limited);
      await expect(read.queryIndex(byLabel, args)).rejects.toMatchObject(
        limited,
      );
      const second = await first.next!();
      expect(second.results[0].documentId).toBe("wb");
      expect(second.nextCursor).not.toBe(first.nextCursor);
      await expect(first.next!()).rejects.toMatchObject(stale);
      expect((await second.next!()).results[0].documentId).toBe("ec");
      expect(east.retention.size).toBe(1);
      expect(west.retention.size).toBe(1);
      expect(listeners.size).toBe(1);
      notify({ kind: "purge", documentId: "wb" });
      await expect(second.next!()).rejects.toMatchObject(stale);
      expect(east.retention.size + west.retention.size + listeners.size).toBe(
        0,
      );
    },
  );

  it.each([false, true])(
    "rotates only the requested cursor under pressure with snapshot=%s",
    async (snapshot) => {
      const { read, east } = three();
      restrict(east, { maxCursors: 2 });
      const args = { limit: 1, snapshot };
      const first = await read.queryIndex(byLabel, args);
      const independent = await read.queryIndex(byLabel, {
        ...args,
        direction: "desc",
      });
      const second = await first.next!();
      const reverse = await independent.next!();
      expect((await second.next!()).results[0].documentId).toBe("ec");
      expect((await reverse.next!()).results[0].documentId).toBe("ea");
      await expect(first.next!()).rejects.toMatchObject(stale);
      await expect(independent.next!()).rejects.toMatchObject(stale);
    },
  );

  it("charges query data independently of authorized paging controls", async () => {
    const { read, east } = three();
    restrict(east, { maxQueryBytes: 16 });
    const first = await read.queryIndex(byLabel, {
      ...pinned,
      timeoutMs: 1000,
    });
    expect((await first.next!()).results[0].documentId).toBe("wb");
    await expect(
      read.queryIndex(byLabel, { eq: ["x".repeat(17)] }),
    ).rejects.toMatchObject(limited);
  });

  it("counts transferred values, adapter evidence and proof bytes, releasing failed reservations", async () => {
    const { read, east, west, listeners } = three();
    restrict(west, { maxCursorBytes: 50_000 });
    east.retainedBytes = 30_000;
    west.retainedBytes = 30_000;
    await expect(read.queryIndex(byLabel, pinned)).rejects.toMatchObject(
      limited,
    );
    east.retainedBytes = west.retainedBytes = 0;
    west.inputs = [label("wb", "B".repeat(30_000))];
    await expect(read.queryIndex(byLabel, pinned)).rejects.toMatchObject(
      limited,
    );
    expect(west.retention.size + east.retention.size + listeners.size).toBe(0);
    west.inputs = [label("wb", "B")];
    await expect(
      read.queryIndex(byLabel, {
        limit: 1,
        consistencyToken: proof("p".repeat(30_000)),
      }),
    ).rejects.toMatchObject(limited);
    expect(west.retention.size + east.retention.size + listeners.size).toBe(0);
    const page = await read.queryIndex(byLabel, pinned);
    expect((await page.next!()).results[0].documentId).toBe("wb");
  });

  it("separates internal owner evidence from the caller's advertised allowance", async () => {
    const { read, east, west, notify } = three({ maxCursorBytes: 200_000 });
    restrict(east, { maxCursorBytes: 50_000 });
    west.retainedBytes = 1_000;
    west.internalBytes = 100_000;
    const page = await read.queryIndex(byLabel, pinned);
    expect((await page.next!()).results[0].documentId).toBe("wb");
    await expect(read.queryIndex(byLabel, pinned)).rejects.toMatchObject(
      unavailable,
    );
    notify({ kind: "purge", documentId: "wb" });
    expect((await read.queryIndex(byLabel, pinned)).results[0].documentId).toBe(
      "ea",
    );
  });

  it.each([undefined, -1, 0.5, NaN, Number.MAX_SAFE_INTEGER + 1])(
    "refuses a partition with retainedBytes=%s only when pinning",
    async (estimate) => {
      const { read, west, east, listeners } = three();
      west.retainedBytes = estimate;
      await expect(read.queryIndex(byLabel, pinned)).rejects.toMatchObject(
        missing,
      );
      expect(west.retention.size + east.retention.size + listeners.size).toBe(
        0,
      );
      const live = await read.queryIndex(byLabel, { limit: 1 });
      expect((await live.next!()).results[0].documentId).toBe("wb");
    },
  );

  it("requires conservative internal evidence and a purge feed for every owner", async () => {
    const { read, west, east } = three({ watch: undefined });
    west.internalBytes = 10;
    west.retainedBytes = 11;
    await expect(read.queryIndex(byLabel, pinned)).rejects.toMatchObject(
      missing,
    );
    west.internalBytes = 11;
    west.watchRetention = false;
    await expect(read.queryIndex(byLabel, pinned)).rejects.toMatchObject(
      missing,
    );
    expect(east.retention.size).toBe(0);
    expect((await read.queryIndex(byLabel)).results).toHaveLength(3);
    await expect(read.queryIndex(byLabel, { limit: 1 })).rejects.toMatchObject(
      missing,
    );
    expect(east.retention.size).toBe(0);
    west.watchRetention = true;
    const first = await read.queryIndex(byLabel, pinned);
    for (const emit of west.retention)
      emit({ kind: "purge", documentId: "unknown" });
    const second = await first.next!();
    for (const emit of west.retention)
      emit({ kind: "purge", documentId: "wb" });
    expect(west.retention.size + east.retention.size).toBe(0);
    await expect(first.next!()).rejects.toMatchObject(stale);
    await expect(second.next!()).rejects.toMatchObject(stale);
  });

  it("applies request-wide refusal before cursor checks and never revives a withdrawn snapshot", async () => {
    const { read, west, state } = three();
    const first = await read.queryIndex(byLabel, pinned);
    const second = await first.next!();
    const args = { ...pinned, cursor: first.nextCursor };
    state.binding = "session-b";
    west.session = false;
    await expect(read.queryIndex(byLabel, args)).rejects.toMatchObject(denied);
    state.binding = "session-a";
    await expect(
      read.queryIndex(byLabel, { ...args, direction: "desc" }),
    ).rejects.toMatchObject(denied);
    west.session = true;
    expect((await second.next!()).results[0].documentId).toBe("ec");
    west.session = false;
    await expect(read.explainIndex(byLabel, args)).rejects.toMatchObject(
      denied,
    );
    west.session = true;
    expect(west.retention.size).toBe(0);
    await expect(first.next!()).rejects.toMatchObject(stale);
    await expect(second.next!()).rejects.toMatchObject(stale);
  });

  it("fences requested containers while keeping unrelated purge events invisible", async () => {
    const { read, east, west, notify } = route(byDrive);
    for (const [owner, documentId] of [
      [east, "ea"],
      [west, "wb"],
    ] as const) {
      owner.inputs = [
        {
          documentId,
          dependency: byDrive.dependencies[0],
          hit: { documentId, branch: "main", key: [documentId] },
        },
      ];
    }
    const args = { ...pinned, driveId: "drive", folderId: "folder" };
    const first = await read.queryIndex(byDrive, args);
    notify({ kind: "purge", documentId: "other-folder" });
    expect((await first.next!()).results[0].documentId).toBe("wb");
    notify({ kind: "purge", documentId: "folder" });
    await expect(first.next!()).rejects.toMatchObject(stale);
    const second = await read.queryIndex(byDrive, args);
    west.container = "deny";
    await expect(second.next!()).rejects.toMatchObject(denied);
    west.container = "allow";
    await expect(second.next!()).rejects.toMatchObject(stale);
  });

  it("retires the reader's saved plan when its audience is lost during owner revalidation", async () => {
    const { read, state, east } = three();
    const snapshot = await read.queryIndex(byLabel, pinned);
    const live = await read.queryIndex(byLabel, {
      limit: 1,
      direction: "desc",
    });
    state.binding = "session-b";
    const unaffected = await read.queryIndex(byLabel, pinned);
    state.binding = "session-a";
    east.validate = () => {
      state.admitted = false;
      return true;
    };
    await expect(read.queryIndex(byLabel, {})).rejects.toMatchObject(denied);
    state.admitted = true;
    east.validate = undefined;
    await expect(snapshot.next!()).rejects.toMatchObject(stale);
    await expect(live.next!()).rejects.toMatchObject(stale);
    state.binding = "session-b";
    expect((await unaffected.next!()).results[0].documentId).toBe("wb");
  });

  it("rechecks actual owner assignment even when a placement adapter reuses its epoch", async () => {
    const { read, placements } = three();
    const first = await read.queryIndex(byLabel, pinned);
    placements.set("wb", "east");
    await expect(first.next!()).rejects.toMatchObject(stale);
    placements.set("wb", "west");
    await expect(first.next!()).rejects.toMatchObject(stale);
  });

  it.each([false, true])(
    "withdraws authorization drives outside returned inputs with snapshot=%s",
    async (snapshot) => {
      const { read, east, west } = three({ watch: undefined });
      const documents = ["authorized-drive"];
      east.retainedDocuments = documents;
      const first = await read.queryIndex(byLabel, { limit: 1, snapshot });
      documents[0] = "changed-after-read";
      for (const emit of west.retention)
        emit({ kind: "purge", documentId: "changed-after-read" });
      expect((await first.next!()).results[0].documentId).toBe("wb");
      for (const emit of west.retention)
        emit({ kind: "purge", documentId: "authorized-drive" });
      await expect(first.next!()).rejects.toMatchObject(stale);
    },
  );

  it.each([false, true])(
    "restarts capture when a drive purge races release with snapshot=%s",
    async (snapshot) => {
      const { read, east, west, notify } = three();
      west.retainedDocuments = ["authorized-drive"];
      east.validate = () => {
        if (east.tokens.length === 1) {
          east.inputs = [];
          west.retainedDocuments = [];
          notify({ kind: "purge", documentId: "authorized-drive" });
        }
        return true;
      };
      const page = await read.queryIndex(byLabel, { limit: 1, snapshot });
      expect(east.tokens).toHaveLength(2);
      expect(page.results[0].documentId).toBe("wb");
      expect(page.nextCursor).toBeUndefined();
    },
  );

  it("checks the shape and charges the retained size of live drive dependencies", async () => {
    const { read, west } = three();
    restrict(west, { maxCursorBytes: 50_000 });
    west.retainedDocuments = [" "];
    await expect(read.queryIndex(byLabel, { limit: 1 })).rejects.toMatchObject(
      unavailable,
    );
    west.retainedDocuments = ["x".repeat(30_000)];
    await expect(read.queryIndex(byLabel, { limit: 1 })).rejects.toMatchObject(
      limited,
    );
    expect(west.retention.size).toBe(0);
  });

  it.each([false, true])(
    "reserves private ancestors against infrastructure alone with snapshot=%s",
    async (snapshot) => {
      const { read, east, west, notify } = three({ maxCursorBytes: 300_000 });
      const args = { snapshot, limit: 1 };
      restrict(east, { maxCursorBytes: 50_000, maxCursors: 1 });
      const parent = "hidden-ancestor-".repeat(2_000);
      const ancestors = [parent];
      west.retainedAuthority = ancestors;
      west.internalBytes = 62_000;
      const first = await read.queryIndex(byLabel, args);
      expect(JSON.stringify(first)).not.toContain("hidden-ancestor");
      ancestors[0] = "overwritten";
      notify({ kind: "purge", documentId: "overwritten" });
      expect(
        await read.explainIndex(byLabel, { ...args, cursor: first.nextCursor }),
      ).toMatchObject({ binding: "matched" });
      notify({ kind: "purge", documentId: parent });
      await expect(first.next!()).rejects.toMatchObject(stale);
      expect(west.retention.size).toBe(0);

      const pressured = three({ maxCursorBytes: 50_000 });
      pressured.west.retainedAuthority = [parent];
      pressured.west.internalBytes = 62_000;
      await expect(
        pressured.read.queryIndex(byLabel, args),
      ).rejects.toMatchObject(unavailable);
      expect(pressured.west.retention.size).toBe(0);
    },
  );

  it.each([false, true])(
    "rejects invalid private IDs and races with private purges before release with snapshot=%s",
    async (snapshot) => {
      const { read, east, west, notify } = three();
      const args = { snapshot, limit: 1 };
      west.retainedAuthority = [" "];
      await expect(read.queryIndex(byLabel, args)).rejects.toMatchObject(
        unavailable,
      );
      west.retainedAuthority = ["authority"];
      east.validate = () => {
        if (west.retainedAuthority?.length) {
          west.retainedAuthority = [];
          east.inputs = [];
          notify({ kind: "purge", documentId: "authority" });
        }
        return true;
      };
      const current = await read.queryIndex(byLabel, args);
      expect(current.results).toMatchObject([{ documentId: "wb" }]);
      expect(current.nextCursor).toBeUndefined();
      expect(west.retention.size).toBe(0);
    },
  );

  it("discards a first cut when a purge races release and retries only affected captures", async () => {
    const { read, east, west, notify } = three();
    east.validate = () => {
      if (east.tokens.length === 1) {
        west.inputs = [];
        notify({ kind: "purge", documentId: "wb" });
      } else notify({ kind: "purge", documentId: "unknown" });
      return true;
    };
    const page = await read.queryIndex(byLabel, pinned);
    expect(east.tokens).toHaveLength(2);
    expect((await page.next!()).results[0].documentId).toBe("ec");
  });

  it("shares the original expiry across pages and releases listeners when only unrelated cursors remain", async () => {
    vi.useFakeTimers();
    const { read, state, east, west, listeners } = three();
    restrict(east, { snapshotLifetimeMs: 100 });
    const first = await read.queryIndex(byLabel, pinned);
    await vi.advanceTimersByTimeAsync(60);
    const second = await first.next!();
    state.binding = "session-b";
    const other = await read.queryIndex(byLabel, pinned);
    expect(east.retention.size).toBe(2);
    await vi.advanceTimersByTimeAsync(41);
    expect(east.retention.size).toBe(1);
    expect((await other.next!()).results[0].documentId).toBe("wb");
    state.binding = "session-a";
    await expect(first.next!()).rejects.toMatchObject(stale);
    await expect(second.next!()).rejects.toMatchObject(stale);
    await vi.advanceTimersByTimeAsync(60);
    expect(listeners.size + east.retention.size + west.retention.size).toBe(0);
  });

  it("reclaims session-bound evidence without another request", async () => {
    vi.useFakeTimers();
    const { read, state, east, west, listeners } = three();
    state.expiresAt = Date.now() + 10;
    const first = await read.queryIndex(byLabel, pinned);
    await vi.advanceTimersByTimeAsync(11);
    expect(listeners.size + east.retention.size + west.retention.size).toBe(0);
    await expect(first.next!()).rejects.toMatchObject(denied);
  });

  it("keeps live anchors for at most sixty seconds and withdraws purged keys", async () => {
    vi.useFakeTimers();
    const { read, east, west, listeners, notify } = three();
    const first = await read.queryIndex(byLabel, { limit: 1 });
    notify({ kind: "purge", documentId: "ec" });
    expect((await first.next!()).results[0].documentId).toBe("wb");
    notify({ kind: "purge", documentId: "ea" });
    await expect(first.next!()).rejects.toMatchObject(stale);
    const second = await read.queryIndex(byLabel, { limit: 1 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(listeners.size + east.retention.size + west.retention.size).toBe(0);
    await expect(second.next!()).rejects.toMatchObject(stale);
  });

  it("cannot publish a cursor after a reset during validation", async () => {
    const { read, east, west, listeners, notify } = three();
    const first = await read.queryIndex(byLabel, pinned);
    east.validate = () => {
      notify({ kind: "reset" });
      return true;
    };
    await expect(first.next!()).rejects.toMatchObject(stale);
    await expect(read.queryIndex(byLabel, pinned)).rejects.toMatchObject(
      unavailable,
    );
    expect(listeners.size + east.retention.size + west.retention.size).toBe(0);
    east.validate = undefined;
    await expect(first.next!()).rejects.toMatchObject(stale);
  });

  it("delivers the successor when disposing the replaced cursor cancels the request", async () => {
    const controller = new AbortController();
    const { read, east, west } = three({
      maxCursors: 1,
      watch() {
        return () => controller.abort();
      },
    });
    const first = await read.queryIndex(byLabel, { limit: 1 });
    const second = await read.queryIndex(byLabel, {
      limit: 1,
      cursor: first.nextCursor,
      signal: controller.signal,
    });
    expect(controller.signal.aborted).toBe(true);
    expect(second.results[0].documentId).toBe("wb");
    await expect(second.next!()).rejects.toMatchObject({
      code: "INDEX_TIMEOUT",
    });
    const last = await read.queryIndex(byLabel, {
      limit: 1,
      cursor: second.nextCursor,
    });
    expect(last.results[0].documentId).toBe("ec");
    for (const emit of east.retention) emit({ kind: "reset" });
    expect(east.retention.size + west.retention.size).toBe(0);
  });

  it("releases purge observers immediately when a stalled capture is cancelled", async () => {
    const { read, east, west, listeners } = three();
    const controller = new AbortController();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    west.beforeRead = () => {
      entered.resolve();
      return release.promise;
    };
    const pending = read.queryIndex(byLabel, {
      ...pinned,
      signal: controller.signal,
    });
    await entered.promise;
    expect(west.retention.size).toBe(1);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
    expect(listeners.size + east.retention.size + west.retention.size).toBe(0);
    release.resolve();
  });

  it("preserves private join tie-breakers when a seek anchor omits included values", async () => {
    const { read, east, west } = route(joined);
    east.inputs = [
      source(joined, "ea", { label: "invoice", link: "paid" }, "l"),
    ];
    west.inputs = [
      source(joined, "wb", { tag: "paid" }, "r"),
      source(joined, "wc", { tag: "paid" }, "r"),
    ];
    for (const snapshot of [true, false]) {
      const first = await read.queryIndex(joined, { snapshot, limit: 1 });
      const second = await first.next!();
      expect(second.results).toEqual(first.results);
      expect(second.nextCursor).toBeUndefined();
    }
  });
});
