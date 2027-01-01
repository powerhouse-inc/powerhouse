import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { defineDocumentModel, materialize, ph } from "document-model";
import { Pool } from "pg";
import { PgDatabase, PG_URL } from "../../purge/e2e/harness.js";
import { Kysely, PostgresDialect } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { expect, it, onTestFinished } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../../src/core/reactor-client-builder.js";
import type { Database } from "../../../src/core/types.js";
import type {
  IndexHostPolicy,
  IndexLocalPartition,
} from "../../../src/indexes/catalog.js";
import { bindModelIndexes } from "../../../src/indexes/client.js";
import {
  retireLocalIndexStore,
  type IndexLocalDisposal,
} from "../../../src/indexes/local-retirement.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { TestP256Signer } from "../../utils/p256-signer.js";

const model = defineDocumentModel({
  name: "Bookmark",
  id: "test/bookmark",
  extension: ".book",
  description: "",
  version: 1,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("BookmarkState", {
        fields: { title: ph.String({ required: true }) },
      }),
      initialValue: { title: "Home" },
    },
    local: {
      schema: ph.object("BookmarkLocalState", {
        fields: { favorite: ph.Boolean({ required: true }) },
      }),
      initialValue: { favorite: false },
    },
  },
});
const actions = model.module("bookmarks", {
  operations: ({ global, local }) => ({
    rename: global({
      input: { title: ph.String({ required: true }) },
      reduce(state, input) {
        state.title = input.title;
      },
    }),
    star: local({
      input: { favorite: ph.Boolean({ required: true }) },
      reduce(state, input) {
        state.favorite = input.favorite;
      },
    }),
  }),
});
const Bookmark = materialize(
  model.version({
    modules: [actions],
    indexes: ({ doc, index }) => ({
      byTitle: index(doc.state.global.title),
      byStar: index(doc.state.local.favorite),
      mixed: index([doc.state.local.favorite, doc.state.global.title]),
    }),
  }),
);
const { byTitle, byStar, mixed } = Bookmark.indexes;
const alice = await TestP256Signer.create();
const owner: IndexLocalPartition = {
  user: "alice",
  device: "desktop",
  incarnation: "install-1",
  session: "session-1",
  signal: new AbortController().signal,
  ready: () => true,
  isCurrent: (subject) => !subject || subject.key === alice.did,
};

async function open(
  local?: IndexLocalPartition,
  target?: string | URL,
  options: Partial<IndexHostPolicy> = {},
) {
  const pool =
    target instanceof URL
      ? new Pool({ connectionString: target.toString() })
      : undefined;
  const pg = target instanceof URL ? undefined : new PGlite(target);
  const db = new Kysely<Database>({
    dialect: pool ? new PostgresDialect({ pool }) : new PGliteDialect(pg!),
  });
  const policy = { tenant: "test", revision: "1", local, ...options };
  const builder = new ReactorBuilder()
    .withKysely(db)
    .withDocumentModelSources([Bookmark])
    .withIndexPolicy(policy);
  const signer = alice.asISigner();
  let closed = false;
  async function dispose() {
    if (pg && !pg.closed) await pg.close();
    if (pool && !pool.ending) await pool.end();
  }
  onTestFinished(dispose);
  const host = await new ReactorClientBuilder()
    .withReactorBuilder(builder)
    .withSigner(signer)
    .buildModule()
    .catch(async (error: unknown) => {
      await dispose();
      throw error;
    });
  const store = modelIndexStore(host.documentView)!;
  const close = async () => {
    if (closed) return;
    closed = true;
    await host.reactorModule!.shutdown();
    await dispose();
  };
  onTestFinished(close);
  const add = async () => {
    const { documentId } = await (
      await host.write.create(Bookmark.utils.createDocument())
    ).readable;
    await (
      await host.write.execute(documentId, "main", [
        Bookmark.actions.star({ favorite: true }),
      ])
    ).readable;
    return documentId;
  };
  await store.flush();
  return {
    host,
    store,
    policy,
    read: host.read,
    write: host.write,
    add,
    close,
  };
}

it("tracks a local key and its combined global value", async () => {
  const { read, write, add, store } = await open(owner);
  const id = await add();
  await store.flush();
  expect(
    (await read.queryIndex(byStar, { consistency: "complete" })).results,
  ).toMatchObject([{ documentId: id, key: [true] }]);
  expect((await read.queryIndex(mixed)).results).toMatchObject([
    { documentId: id, key: [true, "Home"] },
  ]);
  await (
    await write.execute(id, "main", [
      Bookmark.actions.rename({ title: "Updated" }),
    ])
  ).readable;
  expect(
    (await read.queryIndex(mixed, { consistency: "complete" })).results,
  ).toMatchObject([{ documentId: id, key: [true, "Updated"] }]);
  expect((await read.queryIndex(byTitle)).results).toMatchObject([
    { documentId: id, key: ["Updated"] },
  ]);
}, 45000);

it("does not attach another account to the local state retained on disk", async () => {
  const path = await mkdtemp(join(tmpdir(), "bookmark-"));
  onTestFinished(() => rm(path, { force: true, recursive: true }));
  const first = await open(owner, path);
  await first.add();
  await first.store.flush();
  expect((await first.read.queryIndex(byStar)).results).toHaveLength(1);
  await first.close();
  await expect(
    open({ ...owner, user: "bob", session: "session-2" }, path),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
}, 55000);

it("closes mixed and replicated plans offline without hiding authoritative local keys", async () => {
  let online = true;
  const { read, add } = await open({
    ...owner,
    ready: (handle) => online || handle.name === byStar.name,
  });
  const id = await add();
  expect((await read.queryIndex(mixed)).results).toHaveLength(1);
  online = false;
  await expect(read.queryIndex(mixed)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(
    read.queryIndex(byTitle, { consistency: "eventual" }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  await expect(
    read.explainIndex(mixed, {}, { documentId: id }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  expect((await read.queryIndex(byStar)).results).toHaveLength(1);
  online = true;
  expect(
    (await read.queryIndex(mixed, { consistency: "complete" })).results,
  ).toHaveLength(1);
}, 45000);

it("retires saved results on proof loss and keeps independent local pages", async () => {
  let online = true;
  let notify: (() => Promise<void>) | undefined;
  const { add, read, store } = await open(
    { ...owner, ready: (handle) => online || handle.name === byStar.name },
    undefined,
    {
      onChange(reconcile) {
        notify = reconcile;
        return () => {
          notify = undefined;
        };
      },
    },
  );
  await add();
  await add();
  await store.flush();
  const options = { snapshot: true, limit: 1 };
  const copy = await read.queryIndex(mixed, options);
  const star = await read.queryIndex(byStar, options);
  online = false;
  await notify!();
  online = true;
  await notify!();
  await expect(copy.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  expect((await star.next!()).results).toHaveLength(1);
  expect(
    (await read.queryIndex(mixed, { consistency: "complete" })).results,
  ).toHaveLength(2);
}, 45000);

it("ends a subscription and its pinned pages when ownership ends", async () => {
  const session = new AbortController();
  const { read, add, store } = await open({ ...owner, signal: session.signal });
  await add();
  await add();
  await store.flush();
  const page = await read.queryIndex(mixed, { snapshot: true, limit: 1 });
  const end = Promise.withResolvers<string>();
  const sub = await read.subscribeIndex(
    byStar,
    {},
    {
      error: (e) => end.resolve(e.code),
      invalidate: () => end.resolve("invalidate"),
    },
  );
  try {
    session.abort();
    await expect(read.queryIndex(byStar)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    await expect(page.next!()).rejects.toMatchObject({ code: "INDEX_DENIED" });
    await expect(end.promise).resolves.toBe("INDEX_DENIED");
  } finally {
    sub.unsubscribe();
  }
}, 45000);

it("requires an owned empty store instead of inferring ownership from existing rows", async () => {
  const path = await mkdtemp(join(tmpdir(), "bookmark-"));
  onTestFinished(() => rm(path, { force: true, recursive: true }));
  const shared = await open(undefined, path);
  let retired = false;
  await expect(
    retireLocalIndexStore(shared.host.reactorModule!, {
      record() {
        retired = true;
        return Promise.resolve();
      },
      erase() {
        retired = true;
        return Promise.resolve();
      },
    }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  expect(retired).toBe(false);
  await shared.add();
  expect(
    (await shared.read.inspectIndexes()).entries.map((row) => row.id.at(-1)),
  ).toEqual(["byTitle"]);
  await shared.close();
  await expect(open(owner, path)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
}, 55000);

it("rebuilds local claims under a new session and refuses the previous cursor", async () => {
  const path = await mkdtemp(join(tmpdir(), "bookmark-"));
  onTestFinished(() => rm(path, { force: true, recursive: true }));
  const first = await open(owner, path);
  await first.add();
  await first.add();
  await first.store.flush();
  const old = await first.read.queryIndex(mixed, { snapshot: true, limit: 1 });
  const previous = first.store.identify(mixed);
  const { token } = await (
    await first.write.execute(old.results[0].documentId, "main", [
      Bookmark.actions.rename({ title: "New" }),
    ])
  ).readable;
  expect(
    (await first.read.queryIndex(mixed, { consistencyToken: token })).results,
  ).toHaveLength(2);
  await first.close();
  const second = await open({ ...owner, session: "another" }, path);
  expect(second.store.identify(mixed).binding).not.toBe(previous.binding);
  expect(
    (await second.read.queryIndex(mixed, { consistency: "complete" })).results,
  ).toHaveLength(2);
  await expect(
    second.read.queryIndex(mixed, {
      snapshot: true,
      limit: 1,
      cursor: old.nextCursor,
    }),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  await expect(
    second.read.queryIndex(mixed, { consistencyToken: token }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  expect(second.store.identify(mixed).authority).toBe(previous.authority);
}, 55000);

it("denies stale callers even for replicated data in a dedicated store", async () => {
  const { read, add, policy } = await open(owner);
  await add();
  const foreign = bindModelIndexes(read, {
    subject: { key: "foreign" },
    binding: "foreign",
    admit: () => true,
    audience: () => true,
    authorize: () => true,
  });
  await expect(foreign.queryIndex(byTitle)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
  expect((await read.queryIndex(byTitle)).results).toHaveLength(1);
  policy.local = { ...owner, user: "bob" };
  await expect(read.queryIndex(mixed)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
  policy.local = owner;
  await expect(read.queryIndex(mixed)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
}, 45000);

it("withdraws an in-flight read on sign-out without waiting for the policy service", async () => {
  const session = new AbortController();
  const blocked = Promise.withResolvers<boolean>();
  const reached = Promise.withResolvers<void>();
  const { read, add } = await open(
    { ...owner, signal: session.signal },
    undefined,
    {
      allow: () => {
        reached.resolve();
        return blocked.promise;
      },
    },
  );
  await add();
  const page = read.queryIndex(byStar, { timeoutMs: 3000 });
  await reached.promise;
  session.abort();
  try {
    await expect(page).rejects.toMatchObject({ code: "INDEX_DENIED" });
  } finally {
    blocked.resolve(true);
  }
}, 45000);

it.runIf(process.env.REACTOR_TEST_PG_URL)(
  "fences the old host before a second device session can serve or project",
  async () => {
    const database = await PgDatabase.create(
      "index_owner_" + crypto.randomUUID().replaceAll("-", ""),
    );
    onTestFinished(() => database.destroy({ requireDisconnected: true }));
    const url = new URL(PG_URL);
    url.pathname = "/" + database.name;
    const first = await open(owner, url);
    const id = await first.add();
    await first.store.flush();
    const previous = first.store.identify(mixed);
    const { generation } = await first.store.serving(previous);
    for (const local of [
      undefined,
      { ...owner, device: "tablet" },
      { ...owner, incarnation: "another-install" },
    ]) {
      await expect(open(local, url)).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
    }
    await expect(
      open(owner, url, { tenant: "separate" }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect((await first.read.queryIndex(mixed)).results).toHaveLength(1);
    const second = await open({ ...owner, session: "session-2" }, url);
    const current = second.store.identify(mixed);
    expect((await second.store.serving(current)).generation).not.toBe(
      generation,
    );
    await expect(first.read.queryIndex(mixed)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    await expect(first.store.serving(previous)).rejects.toBeDefined();
    let retired = false;
    await expect(
      retireLocalIndexStore(first.host.reactorModule!, {
        record() {
          retired = true;
          return Promise.resolve();
        },
        erase() {
          retired = true;
          return Promise.resolve();
        },
      }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(retired).toBe(false);
    expect((await second.read.queryIndex(mixed)).results).toMatchObject([
      { documentId: id, key: [true, "Home"] },
    ]);
    await (
      await second.write.execute(id, "main", [
        Bookmark.actions.star({ favorite: false }),
      ])
    ).readable;
    expect(
      (await second.read.queryIndex(mixed, { consistency: "complete" }))
        .results,
    ).toMatchObject([{ documentId: id, key: [false, "Home"] }]);
    await first.close();
    expect((await second.read.queryIndex(mixed)).results).toHaveLength(1);
  },
  60000,
);

it("does not erase on a journal outage and retries a permanent revocation", async () => {
  const { host, read, add } = await open(owner);
  await add();
  const seen: string[] = [];
  const journal: IndexLocalDisposal = {
    record() {
      seen.push("record");
      return seen.length === 1
        ? Promise.reject(new Error("offline"))
        : Promise.resolve();
    },
    erase() {
      seen.push("erase");
      return Promise.resolve();
    },
  };
  await expect(
    retireLocalIndexStore(host.reactorModule!, journal),
  ).rejects.toThrow("offline");
  expect(seen).toEqual(["record"]);
  await expect(read.queryIndex(byStar)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
  await retireLocalIndexStore(host.reactorModule!, journal);
  expect(seen).toEqual(["record", "record", "erase"]);
}, 45000);

it("retires an installation, drains reads, and retries an interrupted disposal without reviving its data", async () => {
  const path = await mkdtemp(join(tmpdir(), "bookmark-dispose-"));
  onTestFinished(() => rm(path, { force: true, recursive: true }));
  const { host, read, add, close } = await open(owner, path);
  const module = host.reactorModule!;
  await add();
  const events: string[] = [];
  const recorded = Promise.withResolvers<void>();
  let fail = true;
  const disposal: IndexLocalDisposal = {
    async record(target) {
      expect(target).toMatchObject({
        tenant: "test",
        user: "alice",
        device: "desktop",
        incarnation: "install-1",
        session: owner.session,
      });
      events.push("retire");
      await recorded.promise;
    },
    async erase(target) {
      expect(target.incarnation).toBe("install-1");
      events.push("erase");
      await close();
      if (fail) throw Error("offline");
      await rm(path, { recursive: true, force: true });
    },
  };
  const pending = retireLocalIndexStore(module, disposal);
  const other = retireLocalIndexStore(module, disposal);
  await expect(read.queryIndex(byStar)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
  recorded.resolve();
  for (const result of await Promise.allSettled([pending, other]))
    expect(result.status).toBe("rejected");
  expect(events).toEqual(["retire", "erase"]);
  await expect(
    open({ ...owner, session: "later" }, path),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  fail = false;
  await retireLocalIndexStore(module, disposal);
  await retireLocalIndexStore(module, disposal);
  expect(events).toEqual(["retire", "erase", "erase"]);
  const fresh = await open(
    { ...owner, incarnation: "install-2", session: "fresh" },
    path,
  );
  expect((await fresh.read.queryIndex(byStar)).results).toEqual([]);
}, 60000);
