import { projectModelIndex } from "document-model";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import { bindModelIndexes } from "../../src/indexes/client.js";
import { supportsModelIndexes } from "../../src/indexes/types.js";
import { afterEach, expect, it } from "vitest";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { Assignment, build, withoutIndexes } from "./fixture.js";

let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});

it("captures committed state and replaces only contributions whose inputs changed", async () => {
  host = await build();
  const { client, documentView } = host;
  const db = host.reactorModule!.database;
  const indexes = modelIndexStore(documentView)!;
  const doc = await (
    await client.write.create(Assignment.utils.createDocument())
  ).document();
  const id = doc.header.id;
  await indexes.flush();
  const label = indexes.identify(Assignment.indexes.byLabel);
  const { generation } = await indexes.serving(label);
  const read = () =>
    db
      .selectFrom("IndexInput")
      .selectAll()
      .where("generation", "=", generation)
      .where("documentId", "=", id)
      .executeTakeFirstOrThrow();
  const initial = await read();
  expect(initial).toMatchObject({ outcome: "published", version: 1 });
  const entry = () =>
    db
      .selectFrom("IndexEntry")
      .selectAll()
      .where("input", "=", initial.id)
      .executeTakeFirstOrThrow();
  expect(JSON.parse((await entry()).entry)).toMatchObject({
    documentId: id,
    key: ["new"],
    value: { priority: 0 },
  });
  await (
    await client.write.execute(id, "main", [
      Assignment.actions.setNotes({ notes: "in progress" }),
    ])
  ).readable;
  await indexes.flush();
  expect((await read()).revision).toBe(initial.revision);
  await (
    await client.write.execute(id, "main", [
      Assignment.actions.updateTask({ label: "open", priority: 10 }),
    ])
  ).readable;
  await indexes.flush();
  expect((await read()).revision).not.toBe(initial.revision);
  expect(JSON.parse((await entry()).entry)).toMatchObject({
    documentId: id,
    key: ["open"],
    value: { priority: 10 },
  });
  await (
    await client.write.deleteDocument(id)
  ).readable;
  await indexes.flush();
  expect((await read()).outcome).toBe("empty");
  expect(
    await db
      .selectFrom("IndexEntry")
      .select("input")
      .where("input", "=", initial.id)
      .execute(),
  ).toEqual([]);
}, 30000);

async function add(
  host: InProcessReactorClientModule,
  label: string,
  priority: number,
) {
  const handle = await host.write.create(Assignment.utils.createDocument());
  const { documentId } = await handle.readable;
  const update = await host.write.execute(documentId, "main", [
    Assignment.actions.updateTask({ label, priority }),
  ]);
  return update.readable;
}

it.each([{ keyBytes: 4 }, { bytes: 128 }])(
  "uses the same projection budget as preview for %j",
  async (limits) => {
    host = await build(
      new ReactorBuilder().withIndexPolicy({
        tenant: "test",
        revision: "1",
        limits,
      }),
    );
    const { read, write, documentView } = host;
    const { byLabel } = Assignment.indexes;
    const { documentId } = await add(host, "A", 1);
    const doc = await read.get(documentId);
    const { entries } = await projectModelIndex(byLabel, doc, { limits });
    expect(entries).toHaveLength(1);
    await modelIndexStore(documentView)!.flush();
    const strict = {
      consistency: "complete",
      failOnProjectionError: true,
    } as const;
    expect((await read.queryIndex(byLabel, strict)).results).toEqual(entries);

    await (
      await write.execute(documentId, "main", [
        Assignment.actions.updateTask({ label: "A".repeat(128), priority: 1 }),
      ])
    ).readable;
    await modelIndexStore(documentView)!.flush();
    await expect(read.queryIndex(byLabel, strict)).rejects.toMatchObject({
      code: "INDEX_INCOMPLETE",
    });
    await expect(read.queryIndex(byLabel, {})).resolves.toMatchObject({
      partial: true,
      results: [],
    });
  },
  30000,
);

it("reconciles edits made while the last index was removed and invalidates the old snapshot", async () => {
  host = await build();
  const { read, write, documentView } = host;
  const store = modelIndexStore(documentView)!;
  const { registry } = store;
  const { byLabel } = Assignment.indexes;
  const type = Assignment.documentModel.global.id;
  const a = await add(host, "A", 1);
  const b = await add(host, "B", 2);
  const first = await read.queryIndex(byLabel, { snapshot: true, limit: 1 });
  expect(first.results[0].documentId).toBe(a.documentId);
  expect(first.next).toBeDefined();

  registry.unregisterModules(type);
  registry.registerModules(withoutIndexes());
  await store.flush();
  await expect(read.queryIndex(byLabel)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
  await (
    await write.execute(a.documentId, "main", [
      Assignment.actions.updateTask({ label: "Z", priority: 7 }),
    ])
  ).readable;
  await (
    await write.deleteDocument(b.documentId)
  ).readable;
  const c = await add(host, "C", 3);

  registry.unregisterModules(type);
  registry.registerModules(Assignment);
  await store.flush();
  const current = await read.queryIndex(byLabel, {
    consistency: "complete",
    failOnProjectionError: true,
  });
  expect(current.results).toMatchObject([
    { documentId: c.documentId, key: ["C"], value: { priority: 3 } },
    { documentId: a.documentId, key: ["Z"], value: { priority: 7 } },
  ]);
  await expect(first.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
});

it("exposes public typed queries, ordered seeks and an immutable snapshot continuation", async () => {
  host = await build();
  const { client, read } = host;
  const { byLabel, byPriority } = Assignment.indexes;
  const a = await add(host, "A", 1);
  const b = await add(host, "B", 2);
  const c = await add(host, "C", 2);
  expect(supportsModelIndexes(read)).toBe(true);
  const page = await client.queryIndex(byLabel, { snapshot: true, limit: 1 });
  expect(page.results).toEqual([
    {
      documentId: a.documentId,
      branch: "main",
      key: ["A"],
      value: { priority: 1 },
    },
  ]);
  const move = await host.write.execute(b.documentId, "main", [
    Assignment.actions.updateTask({ label: "Z", priority: 2 }),
  ]);
  await move.readable;
  const second = await page.next!();
  expect(second.results.map((hit) => hit.key)).toEqual([["B"]]);
  const third = await second.next!();
  expect(third.results.map((hit) => hit.key)).toEqual([["C"]]);
  expect(third.nextCursor).toBeUndefined();
  expect((await read.queryIndex(byLabel, { eq: ["B"] })).results).toEqual([]);
  expect(
    (
      await read.queryIndex(byPriority, { range: { gte: 1, lt: 3 } })
    ).results.map((x) => x.key),
  ).toEqual([
    [2, "C"],
    [2, "Z"],
    [1, "A"],
  ]);
  expect(
    (
      await read.queryIndex(byPriority, { prefix: [2], range: { gt: "C" } })
    ).results.map((x) => x.key),
  ).toEqual([[2, "Z"]]);
  expect(
    (await read.queryIndex(byPriority, { direction: "desc" })).results.map(
      (x) => x.key,
    ),
  ).toEqual([
    [1, "A"],
    [2, "Z"],
    [2, "C"],
  ]);
  expect(
    (await read.queryIndex(byLabel, { eq: ["C"] })).results[0].documentId,
  ).toBe(c.documentId);
  expect(
    (await read.inspectIndexes()).entries.map((entry) => entry.id[2]),
  ).toEqual(["byLabel", "byPriority"]);
  const plan = await read.explainIndex(
    byLabel,
    { eq: ["A"] },
    { documentId: a.documentId },
  );
  expect(plan).toMatchObject({ binding: "matched", failure: null });
  expect(JSON.stringify(plan)).not.toContain(a.documentId);
}, 30000);

it("rechecks every request, including continuations, and hides contributions before paging", async () => {
  host = await build();
  const a = await add(host, "A", 1);
  const b = await add(host, "B", 2);
  const c = await add(host, "C", 3);
  const { byLabel } = Assignment.indexes;
  const denied = new Set([a.documentId]);
  let admitted = true;
  const access = {
    subject: {},
    binding: "reader",
    admit: () => admitted,
    audience: () => false,
    authorize: (id: string) => !denied.has(id),
  };
  const { read } = host;
  for (const invalid of [{ subject: "" }, { subject: [] }, { binding: 1 }]) {
    expect(() =>
      Reflect.apply(bindModelIndexes, undefined, [
        read,
        { ...access, ...invalid },
      ]),
    ).toThrow(expect.objectContaining({ code: "INDEX_DENIED" }));
  }
  const client = bindModelIndexes(host.read, access);
  const page = await client.queryIndex(byLabel, { limit: 1, snapshot: true });
  expect(page.results.map((x) => x.documentId)).toEqual([b.documentId]);
  expect(page.nextCursor).toBeTruthy();
  const other = bindModelIndexes(host.read, { ...access, binding: "other" });
  await expect(
    other.queryIndex(byLabel, {
      cursor: page.nextCursor,
      limit: 1,
      snapshot: true,
    }),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  denied.add(c.documentId);
  await expect(page.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  denied.delete(c.documentId);
  await expect(page.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  const another = await client.queryIndex(byLabel, {
    limit: 1,
    snapshot: true,
  });
  admitted = false;
  await expect(another.next!()).rejects.toMatchObject({ code: "INDEX_DENIED" });
  admitted = true;
  await expect(another.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  denied.add(c.documentId);
  const visible = await client.queryIndex(byLabel, { limit: 1 });
  expect(visible.next).toBeUndefined();
  expect(visible.partial).toBe(false);
  await expect(
    client.queryIndex(Assignment.indexes.confidential),
  ).rejects.toMatchObject({ code: "INDEX_DENIED" });
  const mismatch = { ...byLabel, planDigest: "stale" };
  await expect(client.queryIndex(mismatch, { limit: 0 })).rejects.toMatchObject(
    { code: "INDEX_INVALID_QUERY" },
  );
  await expect(
    client.queryIndex(mismatch, { cursor: "unknown" }),
  ).rejects.toMatchObject({ code: "INDEX_PLAN_MISMATCH" });
  admitted = false;
  await expect(client.queryIndex(mismatch, { limit: 0 })).rejects.toMatchObject(
    { code: "INDEX_DENIED" },
  );
  expect((await client.inspectIndexes()).entries).toEqual([]);
}, 30000);

it("waits for a writer-bound proof and rejects missing, foreign and unverified proofs", async () => {
  host = await build();
  const { byLabel } = Assignment.indexes;
  const receipt = await add(host, "ready", 8);
  const { token } = receipt;
  expect(token.indexBarrier).toEqual(expect.any(String));
  const result = await host.read.queryIndex(byLabel, {
    consistencyToken: token,
    timeoutMs: 2000,
  });
  expect(result.results.map((hit) => hit.key)).toEqual([["ready"]]);
  await expect(
    host.read.queryIndex(byLabel, {
      consistencyToken: { ...token, indexBarrier: "unverified" },
    }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  const legacy = { ...token };
  delete legacy.indexBarrier;
  await expect(
    host.read.queryIndex(byLabel, { consistencyToken: legacy }),
  ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
  const other = bindModelIndexes(host.read, {
    subject: {},
    binding: "guest",
    admit: () => true,
    audience: () => true,
    authorize: () => true,
  });
  await expect(
    other.queryIndex(byLabel, { consistencyToken: token }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
}, 30000);

it("accepts earlier proofs but rejects an identical-value write committed after a snapshot", async () => {
  host = await build();
  const { byLabel } = Assignment.indexes;
  const first = await add(host, "A", 1);
  const second = await add(host, "B", 2);
  const options = { cursor: undefined, limit: 1, snapshot: true };
  const page = await host.read.queryIndex(byLabel, options);
  expect(page.results[0].documentId).toBe(first.documentId);
  const changed = await host.write.execute(second.documentId, "main", [
    Assignment.actions.updateTask({ label: "B", priority: 2 }),
  ]);
  const { token } = await changed.readable;
  const resume = (consistencyToken: typeof token) =>
    host!.read.queryIndex(byLabel, {
      ...options,
      cursor: page.nextCursor,
      consistencyToken,
    });
  expect((await resume(second.token)).results[0].documentId).toBe(
    second.documentId,
  );
  await expect(resume(token)).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  await expect(
    resume({ ...token, indexBarrier: "unknown" }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  expect((await page.next!()).results[0].documentId).toBe(second.documentId);
}, 30000);

it("seeks through hidden prefixes, suffixes and long equal prefixes in both directions", async () => {
  const reactor = await build();
  host = reactor;
  const { byLabel } = Assignment.indexes;
  const long = "L".repeat(1100);
  const ids: string[] = [];
  for (let offset = 0; offset < 52; offset += 4) {
    const group = await Promise.all(
      [0, 1, 2, 3].map((i) =>
        add(reactor, long + String(i + offset).padStart(2, "0"), 0),
      ),
    );
    ids.push(...group.map((row) => row.documentId));
  }
  await modelIndexStore(reactor.documentView)!.flush();
  const visited = new Set<string>();
  const admitted = new Set(ids);
  const client = bindModelIndexes(reactor.read, {
    subject: {},
    binding: "keyset",
    admit: () => true,
    audience: () => false,
    authorize(id) {
      visited.add(id);
      return admitted.has(id);
    },
  });
  const first = await client.queryIndex(byLabel, { limit: 1 });
  expect(first.results.map((hit) => hit.documentId)).toEqual([ids[0]]);
  expect(visited.has(ids.at(-1)!)).toBe(false);
  admitted.clear();
  for (const i of [18, 23, 31]) admitted.add(ids[i]);
  for (const direction of ["asc", "desc"] as const) {
    let page = await client.queryIndex(byLabel, { limit: 1, direction });
    const actual = [];
    for (;;) {
      expect(page.partial).toBe(false);
      expect(page.results).toHaveLength(1);
      actual.push(page.results[0].documentId);
      if (!page.next) break;
      expect(actual.length).toBeLessThan(admitted.size);
      page = await page.next();
    }
    const expected = [...admitted];
    expect(actual).toEqual(direction === "asc" ? expected : expected.reverse());
    expect(page.nextCursor).toBeUndefined();
  }
  admitted.clear();
  const empty = await client.queryIndex(byLabel, { limit: 1 });
  expect(empty.results).toEqual([]);
  expect(empty.nextCursor).toBeUndefined();
}, 60000);
