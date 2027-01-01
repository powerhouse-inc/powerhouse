import { afterEach, assert, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type { InProcessReactorClientModule } from "../../../src/core/types.js";
import {
  bindModelIndexes,
  queryIndexForCheck,
  queryIndexForDelivery,
  queryIndexForList,
} from "../../../src/indexes/client.js";
import { Assignment, build } from "../fixture.js";

const { byLabel, byPriority } = Assignment.indexes;
let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});

async function setup(limits: {
  maxTimeoutMs?: number;
  maxPageSize?: number;
  maxPinnedSnapshots?: number;
  maxCursorBytes?: number;
  maxCursors?: number;
}) {
  host = await build(
    new ReactorBuilder().withIndexPolicy({
      tenant: "testing",
      revision: "1",
      limits,
    }),
  );
  for (let i = 0; i < 3; i++)
    await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
  const { read } = host;
  return (binding: string) =>
    bindModelIndexes(read, {
      binding,
      subject: {},
      authorize: () => true,
      admit: () => true,
      audience: () => false,
    });
}

it("advertises the actual page and snapshot caps and isolates reader/plan budgets", async () => {
  const reader = await setup({
    maxPageSize: 1,
    maxPinnedSnapshots: 1,
    maxCursors: 3,
  });
  const a = reader("A");
  const b = reader("B");
  const caps = {
    limits: {
      maxPageSize: 1,
      defaultPageSize: 1,
      maxPinnedSnapshots: 1,
      maxCursors: 3,
    },
    defaults: { limit: 1 },
  };
  expect(await a.explainIndex(byLabel, {})).toMatchObject(caps);
  for (const entry of (await a.inspectIndexes()).entries)
    expect(entry).toMatchObject(caps);
  await expect(a.queryIndex(byLabel, { limit: 2 })).rejects.toMatchObject({
    code: "INDEX_INVALID_QUERY",
  });
  const page = await a.queryIndex(byLabel, { snapshot: true });
  const other = await b.queryIndex(byLabel, { snapshot: true });
  const plan = await a.queryIndex(byPriority, { snapshot: true });
  await expect(a.queryIndex(byLabel, { snapshot: true })).rejects.toMatchObject(
    { code: "INDEX_LIMIT" },
  );
  for (const cursor of [other, plan, page]) {
    expect(cursor.results).toHaveLength(1);
    const second = await cursor.next!();
    expect(second.results).toHaveLength(1);
    const third = await second.next!();
    expect(third.results).toHaveLength(1);
    expect(third.next).toBeUndefined();
    expect(
      new Set([cursor, second, third].map((p) => p.results[0].documentId)).size,
    ).toBe(3);
  }
}, 30_000);

it("reports disabled snapshots and keeps live reads available", async () => {
  const reader = (await setup({ maxPinnedSnapshots: 0 }))("A");
  expect(await reader.explainIndex(byLabel, {})).toMatchObject({
    modes: { snapshot: false },
    limits: { snapshotLifetimeMs: 0 },
  });
  await expect(
    reader.queryIndex(byLabel, { snapshot: true }),
  ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
  const live = await reader.queryIndex(byLabel, {
    limit: 1,
    consistency: "complete",
  });
  expect((await live.next!()).results).toHaveLength(1);
}, 30_000);

it("reserves retained bytes only for actual continuations", async () => {
  const reader = (await setup({ maxCursorBytes: 1 }))("A");
  for (const snapshot of [false, true]) {
    await expect(
      reader.queryIndex(byLabel, {
        limit: 1,
        snapshot,
        consistency: "complete",
      }),
    ).rejects.toMatchObject({ code: "INDEX_LIMIT" });
    const page = await reader.queryIndex(byLabel, {
      limit: 3,
      snapshot,
      consistency: "complete",
    });
    expect(page.results).toHaveLength(3);
    expect(page.nextCursor).toBeUndefined();
  }
}, 30_000);

it("does not charge withheld inputs to a visible page, and rechecks grants on continuation", async () => {
  const { read, write } = (host = await build(
    new ReactorBuilder().withIndexPolicy({
      tenant: "testing",
      revision: "1",
      limits: { maxCursorBytes: 8192 },
    }),
  ));
  const permitted = new Set<string>();
  for (let i = 0; i < 2; i++)
    permitted.add(
      (await (await write.create(Assignment.utils.createDocument())).readable)
        .documentId,
    );
  const reader = bindModelIndexes(read, {
    binding: "A",
    subject: {},
    authorize: (id) => permitted.has(id),
    admit: () => true,
    audience: () => false,
  });
  const getPage = () =>
    reader.queryIndex(byLabel, { limit: 1, snapshot: true });
  const before = await getPage();
  expect((await before.next!()).results).toHaveLength(1);
  let hidden = "";
  for (let i = 0; i < 40; i++)
    hidden = (
      await (
        await write.create(Assignment.utils.createDocument())
      ).readable
    ).documentId;
  const compact = bindModelIndexes(read, {
    binding: "B",
    subject: {},
    authorize: (id) => permitted.has(id),
    admit: () => true,
    audience: () => false,
  });
  const after = await compact.queryIndex(byLabel, { limit: 1, snapshot: true });
  expect(after.results).toEqual(before.results);
  await (
    await write.execute(hidden, "main", [
      Assignment.actions.updateTask({ label: "other", priority: 2 }),
    ])
  ).readable;
  expect((await after.next!()).results).toEqual((await before.next!()).results);
  permitted.add(hidden);
  await expect(after.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
}, 30_000);

it("uses the smaller host timeout for admission even with no caller timeout", async () => {
  await setup({ maxTimeoutMs: 50 });
  const reader = bindModelIndexes(host!.read, {
    binding: "slow",
    subject: {},
    admit: () =>
      new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 250)),
    authorize: () => true,
    audience: () => false,
  });
  await expect(reader.queryIndex(byLabel)).rejects.toMatchObject({
    code: "INDEX_TIMEOUT",
  });
}, 30_000);

it.each([true, false])(
  "completes a walk through a single continuation slot (pinned %s)",
  async (snapshot) => {
    const reader = (await setup({ maxPageSize: 1, maxCursors: 1 }))("customer");
    const first = await reader.queryIndex(byLabel, {
      consistency: "complete",
      snapshot,
    });
    const second = await first.next!();
    await expect(first.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    const third = await second.next!();
    expect(third.next).toBeUndefined();
    expect(
      new Set([first, second, third].map((p) => p.results[0].documentId)).size,
    ).toBe(3);
    const restart = await reader.queryIndex(byLabel, {
      consistency: "complete",
      snapshot,
    });
    expect(restart.results).toEqual(first.results);
    await expect(second.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
  },
);

it.each([true, false])(
  "commits a full slot only on delivery and keeps the old cursor on cancellation (pinned %s)",
  async (snapshot) => {
    const client = (await setup({ maxPageSize: 1, maxCursors: 1 }))(
      "subscriber",
    );
    const query = { consistency: "complete", snapshot } as const;
    const first = await client.queryIndex(byLabel, query);
    const args = { ...query, cursor: first.nextCursor! };
    const proposal = await queryIndexForDelivery(client, byLabel, args);
    expect((await queryIndexForCheck(client, byLabel, args)).results).toEqual(
      proposal.page.results,
    );
    await expect(
      queryIndexForDelivery(client, byLabel, args),
    ).rejects.toMatchObject({ code: "INDEX_LIMIT" });
    proposal.finish!(false);
    await expect(
      client.queryIndex(byLabel, {
        ...query,
        cursor: proposal.page.nextCursor,
      }),
    ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
    const retry = await queryIndexForDelivery(client, byLabel, args);
    expect(retry.page.results).toEqual(proposal.page.results);
    retry.finish!(true);
    await expect(first.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    const end = await client.queryIndex(byLabel, {
      ...query,
      cursor: retry.page.nextCursor,
    });
    expect(end.next).toBeUndefined();
  },
);

it("only reclaims a fully consumed snapshot and keeps its siblings retryable until pressure", async () => {
  const client = (
    await setup({ maxPageSize: 1, maxCursors: 5, maxPinnedSnapshots: 1 })
  )("subscriber");
  const query = { snapshot: true, consistency: "complete" } as const;
  const first = await client.queryIndex(byLabel, query);
  const second = await first.next!();
  const sibling = await first.next!();
  const last = await second.next!();
  expect(last.next).toBeUndefined();
  await expect(client.queryIndex(byLabel, query)).rejects.toMatchObject({
    code: "INDEX_LIMIT",
  });
  expect((await sibling.next!()).results).toEqual(last.results);
  expect((await second.next!()).results).toEqual(last.results);
  expect((await client.queryIndex(byLabel, query)).results).toEqual(
    first.results,
  );
  await expect(sibling.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
});

it("keeps the requested cut until handoff even when the first page is the last", async () => {
  const client = (await setup({ maxPinnedSnapshots: 1, maxCursors: 1 }))(
    "delivery",
  );
  const args = { snapshot: true, consistency: "complete", limit: 3 } as const;
  const walking = await client.queryIndex(byLabel, { ...args, limit: 1 });
  const full = await queryIndexForDelivery(client, byLabel, args);
  const key = "changed during release";
  const empty = await queryIndexForDelivery(client, byLabel, {
    ...args,
    eq: [key],
  });
  const { results } = full.page;
  expect(results).toHaveLength(3);
  expect(empty.page.results).toEqual([]);
  expect(full.page.nextCursor).toBeUndefined();
  expect(empty.page.nextCursor).toBeUndefined();
  assert.isDefined(results[0].documentId);
  await (
    await host!.write.execute(results[0].documentId, "main", [
      Assignment.actions.updateTask({ label: key, priority: 3 }),
    ])
  ).readable;
  expect((await client.queryIndex(byLabel, args)).results).not.toEqual(results);
  expect(await full.check()).toMatchObject({ results, hasMore: false });
  expect(await empty.check()).toMatchObject({ results: [], hasMore: false });
  expect(await full.check()).toMatchObject({ results, hasMore: false });
  expect(full.finish?.status()).toBe("ready");
  expect(empty.finish?.status()).toBe("ready");
  full.finish!(true);
  empty.finish!(false);
  expect(full.finish?.status()).toBe("settled");
  expect(empty.finish?.status()).toBe("settled");
  expect((await empty.check()).results).toHaveLength(1);
  expect((await walking.next!()).results).toEqual(results.slice(1, 2));
}, 30000);

it("rechecks all source grants on a terminal first page before handing it off", async () => {
  await setup({ maxCursorBytes: 1 });
  let withheld: string | undefined;
  const client = bindModelIndexes(host!.read, {
    binding: "reader",
    subject: {},
    authorize: (id) => id !== withheld,
    admit: () => true,
    audience: () => false,
  });
  const args = { consistency: "complete", snapshot: true } as const;
  const first = await queryIndexForDelivery(client, byLabel, args);
  expect(first.page.results).toHaveLength(3);
  withheld = first.page.results[0].documentId;
  await expect(first.check()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  expect(first.finish?.status()).toBe("restart");
  first.finish!(false);
  const next = await queryIndexForDelivery(client, byLabel, args);
  expect(next.page.results).toHaveLength(2);
  withheld = undefined;
  await expect(next.check()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  next.finish!(false);
}, 30000);

it("reads each list window from one cut without occupying the reader's cursor", async () => {
  const reader = (
    await setup({ maxPageSize: 1, maxCursors: 1, maxPinnedSnapshots: 1 })
  )("lists");
  const args = {
    limit: 1,
    consistency: "complete",
    snapshot: true,
    failOnProjectionError: true,
  } as const;
  const walking = await reader.queryIndex(byLabel, args);
  const list = await queryIndexForList(reader, byLabel, args, 2);
  expect(list.page.hasMore).toBe(true);
  expect(list.page.results[0]).toEqual(walking.results[0]);
  expect(list.page).not.toHaveProperty("nextCursor");
  const id = list.page.results[0].documentId;
  assert.isDefined(id);
  await (
    await host!.write.execute(id, "main", [
      Assignment.actions.updateTask({ label: "zzz", priority: 3 }),
    ])
  ).readable;
  const second = await walking.next!();
  const third = await second.next!();
  expect(list.page.results).toEqual([...walking.results, ...second.results]);
  expect(await list.check()).toEqual(list.page);
  list.finish(true);
  await expect(list.check()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  const current = await queryIndexForList(reader, byLabel, args, 3);
  expect(current.page.hasMore).toBe(false);
  expect(current.page.results).toHaveLength(3);
  expect(current.page.results[0]).toEqual(second.results[0]);
  expect(current.page.results[1]).toEqual(third.results[0]);
  current.finish(false);
  await expect(current.check()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
}, 30000);

it("checks the full snapshot once per release regardless of internal page count", async () => {
  await setup({ maxPageSize: 1 });
  const authorize = vi.fn(() => true);
  const client = bindModelIndexes(host!.read, {
    binding: "all",
    subject: {},
    authorize,
    admit: () => true,
    audience: () => false,
  });
  const args = {
    limit: 1,
    consistency: "complete",
    snapshot: true,
    failOnProjectionError: true,
  } as const;
  const list = await queryIndexForList(client, byLabel, args, 100);
  expect(list.page.results).toHaveLength(3);
  expect(list.page.hasMore).toBe(false);
  const expected = structuredClone(list.page);
  expect(Reflect.set(list.page.results, 0, list.page.results[1])).toBe(true);
  authorize.mockClear();
  expect(await list.check()).toEqual(expected);
  expect(authorize).toHaveBeenCalledTimes(3);
  list.finish(true);
}, 30000);

it("rechecks grants outside the selected list prefix and refuses a live list read", async () => {
  await setup({ maxCursorBytes: 1 });
  let withheld: string | undefined;
  const client = bindModelIndexes(host!.read, {
    binding: "lists",
    subject: {},
    authorize: (id) => id !== withheld,
    admit: () => true,
    audience: () => false,
  });
  const args = {
    limit: 1,
    consistency: "complete",
    snapshot: true,
    failOnProjectionError: true,
  } as const;
  for (const invalid of [
    { snapshot: false },
    { consistency: "eventual" as const },
    { failOnProjectionError: false },
    { cursor: "external" },
  ]) {
    await expect(
      queryIndexForList(client, byLabel, { ...args, ...invalid }, 1),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
  }
  for (const bound of [0, -1, 1.5, NaN, Infinity, 2 ** 31]) {
    await expect(
      queryIndexForList(client, byLabel, args, bound),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
  }
  const all = await queryIndexForList(client, byLabel, args, 3);
  all.finish(true);
  const list = await queryIndexForList(client, byLabel, args, 1);
  expect(list.page.results).toEqual(all.page.results.slice(0, 1));
  expect(list.page.hasMore).toBe(true);
  withheld = all.page.results[2].documentId;
  await expect(list.check()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  expect(list.finish.status()).toBe("restart");
  list.finish(false);
}, 30000);

it("keeps a proposed first page at its pinned data cut across release checks", async () => {
  const client = (await setup({ maxPageSize: 1, maxPinnedSnapshots: 1 }))(
    "delivery",
  );
  const args = { snapshot: true } as const;
  const proposal = await queryIndexForDelivery(client, byLabel, args);
  const first = proposal.page.results;
  expect(first).toHaveLength(1);
  const next = { ...args, cursor: proposal.page.nextCursor! };
  await expect(client.queryIndex(byLabel, next)).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  assert.isDefined(first[0].documentId);
  await (
    await host!.write.execute(first[0].documentId, "main", [
      Assignment.actions.updateTask({ label: "ZZZ", priority: 3 }),
    ])
  ).readable;
  expect((await queryIndexForCheck(client, byLabel, args)).results).not.toEqual(
    first,
  );
  const { check } = proposal;
  expect(await check()).toMatchObject({ results: first, hasMore: true });
  expect(await check()).toMatchObject({ results: first, hasMore: true });
  await expect(client.queryIndex(byLabel, next)).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  proposal.finish!(true);
  const second = await client.queryIndex(byLabel, next);
  expect(second.results[0].documentId).not.toBe(first[0].documentId);
}, 30000);

it("distinguishes a first reservation from a continuation lost before delivery", async () => {
  const client = (await setup({ maxPageSize: 1 }))("expiring");
  const first = await queryIndexForDelivery(client, byLabel, {
    snapshot: true,
  });
  const kept = await client.queryIndex(byLabel, { snapshot: true });
  const next = await queryIndexForDelivery(client, byLabel, {
    snapshot: true,
    cursor: kept.nextCursor!,
  });
  await first.check();
  await next.check();
  const afterExpiry = Date.now() + 86_400_000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(afterExpiry);
  try {
    expect(first.finish!.status()).toBe("restart");
    expect(next.finish!.status()).toBe("stale");
  } finally {
    clock.mockRestore();
    first.finish!(false);
    next.finish!(false);
  }
}, 30000);

it("withdraws an undelivered cut on a permission change beyond the first page", async () => {
  await setup({ maxPageSize: 1, maxPinnedSnapshots: 1 });
  const visible = new Set<string>();
  let omit: string | undefined;
  const client = bindModelIndexes(host!.read, {
    subject: {},
    binding: "reader",
    authorize(id) {
      visible.add(id);
      return id !== omit;
    },
    admit: () => true,
    audience: () => false,
  });
  const args = { snapshot: true } as const;
  const proposal = await queryIndexForDelivery(client, byLabel, args);
  expect(visible.size).toBe(3);
  omit = [...visible].find((id) => id !== proposal.page.results[0].documentId);
  await expect(proposal.check()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  proposal.finish!(false);
  const retry = await queryIndexForDelivery(client, byLabel, args);
  expect(retry.page.results).toEqual(proposal.page.results);
  retry.finish!(false);
  // A subgraph can omit the cursor while the outer response still needs checking.
  expect(await retry.check()).toMatchObject({
    results: retry.page.results,
    hasMore: true,
  });
  await expect(
    client.queryIndex(byLabel, { ...args, cursor: retry.page.nextCursor }),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
}, 30000);
