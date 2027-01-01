import { PGlite } from "@electric-sql/pglite";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { defineIndex, from } from "document-model";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { AssignmentV2, multiply } from "../fixture-v2.js";
import type {
  Database,
  InProcessReactorClientModule,
} from "../../../src/core/types.js";
import { createIndexAdmin } from "../../../src/indexes/admin.js";
import { captureRead, prepare } from "../../../src/indexes/request.js";
import {
  bindModelIndexes,
  trustedIndexContext,
} from "../../../src/indexes/client.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import type { IndexReadAccess } from "../../../src/indexes/types.js";
import { Assignment, build } from "../fixture.js";

const { byLabel } = Assignment.indexes;
let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});
async function fixture(builder?: ReactorBuilder) {
  host = await build(builder);
  const store = modelIndexStore(host.documentView)!;
  const owner = host;
  const add = async (label: string) => {
    const { documentId } = await (
      await owner.write.create(Assignment.utils.createDocument())
    ).readable;
    await (
      await owner.write.execute(documentId, "main", [
        Assignment.actions.updateTask({ label, priority: 1 }),
      ])
    ).readable;
    return documentId;
  };
  const a = await add("A");
  const b = await add("B");
  await store.flush();
  const access: IndexReadAccess = {
    subject: {},
    binding: "reader",
    admit: () => true,
    audience: () => false,
    authorize: () => true,
  };
  const read = (options: Partial<IndexReadAccess>) =>
    bindModelIndexes(owner.read, { ...access, ...options });
  const { generation } = await store.serving(store.identify(byLabel));
  const fail = (outcome: "failed" | "unknown") =>
    store.database
      .updateTable("IndexInput")
      .set({
        outcome,
        failure:
          outcome === "failed" ? "PH-DM-INDEX-INPUT" : "PH-DM-INDEX-SOURCE",
      })
      .where("generation", "=", generation)
      .where("documentId", "=", a)
      .execute();
  return { a, b, read, fail, owner, store, generation };
}

const secondary = defineIndex({
  name: "secondary",
  sources: { task: Assignment },
  query: ({ db }) => db.selectFrom("task").select("task.priority"),
  key: ["priority"],
});

const servingLookup = 'exists (select "minimum" from';

async function duringRead() {
  const pg = new PGlite();
  onTestFinished(async () => {
    if (!pg.closed) await pg.close();
  });
  let pending: ((sql: string) => void) | undefined;
  const db = new Kysely<Database>({
    dialect: new PGliteDialect(pg),
    log: (event) => pending?.(event.query.sql),
  });
  const owner = await fixture(new ReactorBuilder().withKysely(db));
  return {
    ...owner,
    afterQuery(fragment: string, change: () => void) {
      const effect = vi.fn(change);
      pending = (sql) => {
        if (!sql.includes(fragment)) return;
        pending = undefined;
        effect();
      };
      return effect;
    },
  };
}

it.each(["complete", "eventual"] as const)(
  "preserves an unchanged %s read and its cursor when the catalog changes during generation lookup",
  async (consistency) => {
    const { a, b, store, read, afterQuery } = await duringRead();
    const change = afterQuery(servingLookup, () => {
      store.registry.registerIndexPackages({
        packageName: "other",
        indexes: { secondary },
      });
    });
    const first = await read({}).queryIndex(byLabel, { consistency, limit: 1 });
    expect(change).toHaveBeenCalledOnce();
    expect(first.results.map((row) => row.documentId)).toEqual([a]);
    const remove = afterQuery(servingLookup, () =>
      store.registry.unregisterIndexPackages("other"),
    );
    expect((await first.next!()).results.map((row) => row.documentId)).toEqual([
      b,
    ]);
    expect(remove).toHaveBeenCalledOnce();
  },
  30000,
);

it("offers a retry if consecutive edits supersede both generation lookups", async () => {
  const { store, read, afterQuery } = await duringRead();
  const change = afterQuery(servingLookup, () => {
    store.registry.registerIndexPackages({
      packageName: "other",
      indexes: { secondary },
    });
    afterQuery(servingLookup, () =>
      store.registry.unregisterIndexPackages("other"),
    );
  });
  await expect(read({}).queryIndex(byLabel)).rejects.toMatchObject({
    code: "INDEX_BUILDING",
    retryable: true,
    repair: "retryRead",
  });
  expect(change).toHaveBeenCalledOnce();
  await expect(read({}).queryIndex(byLabel)).resolves.toMatchObject({
    results: [{}, {}],
  });
}, 30000);

it("rechecks permissions if another plan is installed during the final release check", async () => {
  const { a, b, store, read, afterQuery } = await duringRead();
  let allowed = true;
  const change = afterQuery("with access_cut as", () => {
    allowed = false;
    store.registry.registerIndexPackages({
      packageName: "other",
      indexes: { secondary },
    });
  });
  const page = await read({
    authorize: (id) => id !== a || allowed,
  }).queryIndex(byLabel);
  expect(change).toHaveBeenCalledOnce();
  expect(page.results.map((row) => row.documentId)).toEqual([b]);
}, 30000);

it("rechecks witnesses even when the catalog settles before the final query", async () => {
  const { a, b, store, read } = await duringRead();
  let seen = 0;
  const page = await read({
    authorize: async (id) => {
      if (id !== a) return true;
      if (++seen === 2) {
        store.registry.registerIndexPackages({
          packageName: "other",
          indexes: { secondary },
        });
        await store.flush();
        return true;
      }
      return seen < 2;
    },
  }).queryIndex(byLabel);
  expect(seen).toBeGreaterThan(2);
  expect(page.results.map((row) => row.documentId)).toEqual([b]);
}, 30000);

it("does not release rows when the plan being read is withdrawn during a catalog refresh", async () => {
  const { store, read, afterQuery } = await duringRead();
  store.registry.registerIndexPackages({
    packageName: "other",
    indexes: { secondary },
  });
  await store.flush();
  const change = afterQuery("with access_cut as", () =>
    store.registry.unregisterIndexPackages("other"),
  );
  await expect(read({}).queryIndex(secondary)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  expect(change).toHaveBeenCalledOnce();
}, 30000);

it("reports a visible unresolved receipt as partial on every eventual page and never reports a hidden one", async () => {
  const { a, b, read, fail } = await fixture();
  await fail("unknown");
  const full = read({});
  await expect(full.queryIndex(byLabel)).resolves.toMatchObject({
    partial: true,
    results: [{ documentId: b }],
  });
  await expect(
    full.queryIndex(byLabel, { eq: ["none"] }),
  ).resolves.toMatchObject({ partial: true, results: [] });
  await expect(
    full.queryIndex(byLabel, { failOnProjectionError: true }),
  ).rejects.toMatchObject({ code: "INDEX_INCOMPLETE" });
  await expect(
    full.queryIndex(byLabel, { consistency: "complete" }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  await expect(
    read({ authorize: (id) => id !== a }).queryIndex(byLabel),
  ).resolves.toMatchObject({ partial: false, results: [{ documentId: b }] });
}, 30000);

it.each(["unknown", "failed"] as const)(
  "rechecks a visible %s receipt before handing its error to the reader",
  async (outcome) => {
    const { a, b, read, fail } = await fixture();
    await fail(outcome);
    let denied = false;
    const client = read({
      authorize: (id) => {
        if (id !== a) return true;
        if (denied) return false;
        denied = true;
        return true;
      },
    });
    await expect(
      client.queryIndex(byLabel, {
        consistency: "complete",
        failOnProjectionError: true,
      }),
    ).resolves.toMatchObject({ partial: false, results: [{ documentId: b }] });
  },
  30000,
);

it("revalidates earlier decisions when a host permission revision changes during the last check", async () => {
  const { a, b, read } = await fixture();
  let revision = 0,
    checks = 0;
  const client = read({
    authorizationRevision: () => revision,
    authorize: (id) => {
      if (id === b && ++checks === 2) revision++;
      return id !== a || revision === 0;
    },
  });
  const result = await client.queryIndex(byLabel);
  expect(result.results.map((r) => r.documentId)).toEqual([b]);
}, 30000);

it("confirms a field's stored access through the end of a multi-field read", async () => {
  const { a, b, read, owner } = await fixture();
  const checks: Array<(signal: AbortSignal) => Promise<boolean>> = [];
  const client = read({
    observeRelease: (check) => checks.push(check),
  });
  const first = await client.queryIndex(byLabel, { consistency: "complete" });
  expect(first.results.map((row) => row.documentId)).toEqual([a, b]);
  expect(checks).toHaveLength(1);
  const signal = AbortSignal.timeout(15000);
  const confirm = checks[0];
  expect(await confirm(signal)).toBe(true);
  await (
    await owner.write.execute(b, "main", [
      Assignment.actions.updateTask({ label: "B2", priority: 2 }),
    ])
  ).readable;
  expect(await confirm(signal)).toBe(true);
  await (
    await owner.write.deleteDocument(a)
  ).readable;
  expect(await confirm(signal)).toBe(false);
}, 30000);

it("rechecks liveness changed after the first document was checked at release", async () => {
  const { a, b, read, owner } = await fixture();
  let checks = 0;
  const client = read({
    authorize: async (id) => {
      if (id === b && ++checks === 2)
        await (
          await owner.write.deleteDocument(a)
        ).readable;
      return true;
    },
  });
  const result = await client.queryIndex(byLabel);
  expect(result.results.map((r) => r.documentId)).toEqual([b]);
}, 30000);

it("does not release catalog entries whose admission was withdrawn while a later entry was checked", async () => {
  const { read } = await fixture();
  let granted = true;
  const client = read({
    admit: (handle) => {
      if (handle.name === "byPriority") granted = false;
      return handle.name === "byLabel" ? granted : true;
    },
  });
  const result = await client.inspectIndexes();
  expect(result.entries.map((entry) => entry.id[2])).toEqual(["byPriority"]);
}, 30000);

it("recaptures the serving generation for a first page and stales an old live continuation", async () => {
  const { b, owner, store, read, generation } = await fixture();
  const admin = createIndexAdmin(owner.documentView, () => ({
    tenant: "default",
    kind: "operator",
    actor: "tester",
    listedAdmin: true,
    hostSession: false,
    permits: () => true,
  }));
  const page = await owner.read.queryIndex(byLabel, { limit: 1 });
  let swap = true;
  const client = read({
    authorize: async (id) => {
      if (swap && id === b) {
        swap = false;
        await admin.rebuild(byLabel, { generation, requestId: "switch" });
        await store.flush();
      }
      return true;
    },
  });
  const result = await client.queryIndex(byLabel, { timeoutMs: 2000 });
  expect(result.results.map((row) => row.key[0])).toEqual(["A", "B"]);
  await expect(page.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
}, 30000);

it("checks stored identities and keys after authorization and before returning a page", async () => {
  const { a, b, read, store, generation } = await fixture();
  const db = store.database;
  const hidden = read({ authorize: (id) => id !== a });
  const source = await db
    .selectFrom("IndexInput")
    .select("id")
    .where("generation", "=", generation)
    .where("documentId", "=", a)
    .executeTakeFirstOrThrow();
  const hit = {
    key: ["A"],
    value: { priority: 1 },
    branch: "main",
    documentId: a,
  };
  for (const entry of [
    JSON.stringify({ ...hit, documentId: b }),
    JSON.stringify({ ...hit, branch: "archive" }),
    JSON.stringify({ ...hit, key: ["C"] }),
    JSON.stringify({ ...hit, value: { priority: "1" } }),
    "[not a published hit]",
  ]) {
    await db
      .updateTable("IndexEntry")
      .set({ entry })
      .where("input", "=", source.id)
      .execute();
    await expect(
      hidden.queryIndex(byLabel, { limit: 1 }),
    ).resolves.toMatchObject({ partial: false, results: [{ documentId: b }] });
    await expect(
      read({}).queryIndex(byLabel, { limit: 1 }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  }
}, 30000);

it("reselects a family arm when the source upgraded after the scan and before its permission read", async () => {
  const allVersions = defineIndex({
    name: "allVersions",
    sources: {
      v1: from(Assignment.indexes.byLabel, (hit) => ({ label: hit.key[0] })),
      v2: from(AssignmentV2.indexes.byLabel, (hit) => ({ label: hit.key[0] })),
    },
    query: ({ db }) =>
      db
        .selectFrom("v1")
        .select(["v1.label"])
        .unionAll(db.selectFrom("v2").select(["v2.label"])),
    key: ["label"],
  });
  host = await build(
    new ReactorBuilder()
      .withDocumentModelSources([AssignmentV2])
      .withUpgradeManifests([
        {
          documentType: "test/assignment",
          latestVersion: 2,
          supportedVersions: [1, 2],
          upgrades: { v2: { toVersion: 2, upgradeReducer: multiply } },
        },
      ])
      .withModelIndexes({ packageName: "school", indexes: { allVersions } }),
  );
  const owner = host;
  const { documentId } = await (
    await owner.write.create(Assignment.utils.createDocument())
  ).readable;
  const store = modelIndexStore(owner.documentView)!;
  await store.flush();
  const view = owner.documentView;
  const getMany = view.getMany.bind(view);
  vi.spyOn(view, "getMany").mockImplementationOnce(async (...args) => {
    await (
      await owner.write.upgradeDocument(documentId, 2)
    ).readable;
    await store.flush();
    return getMany(...args);
  });
  const result = await owner.read.queryIndex(allVersions, {
    consistency: "complete",
    failOnProjectionError: true,
  });
  expect(result.results).toMatchObject([{ documentId, arm: 1, key: ["new"] }]);
}, 30000);

it("recaptures a first page after cutover between serving and the scan", async () => {
  const { owner, store, generation } = await fixture();
  const admin = createIndexAdmin(owner.documentView, () => ({
    tenant: "default",
    kind: "operator",
    actor: "tester",
    listedAdmin: true,
    hostSession: false,
    permits: () => true,
  }));
  const serving = store.serving.bind(store);
  vi.spyOn(store, "serving").mockImplementationOnce(async (plan) => {
    const initial = await serving(plan);
    await admin.rebuild(byLabel, { generation, requestId: "switchBeforeScan" });
    await store.flush();
    return initial;
  });
  const result = await owner.read.queryIndex(byLabel, { snapshot: true });
  expect(result.results.map((hit) => hit.key[0])).toEqual(["A", "B"]);
}, 30000);

it("ends an unqualified subscription when another package replaces its owner", async () => {
  const { read, store } = await fixture();
  store.registry.registerIndexPackages({
    packageName: "first",
    indexes: { secondary },
  });
  await store.flush();
  let notify = () => {};
  const stop = vi.fn();
  vi.spyOn(store, "watch").mockImplementation((fn) => {
    notify = fn;
    return stop;
  });
  const event = Promise.withResolvers<string>();
  const client = read({
    admit(_, [owner]) {
      if (owner !== "first") event.resolve("followed replacement");
      return true;
    },
  });
  const subscription = await client.subscribeIndex(
    secondary,
    {},
    {
      invalidate: () => event.resolve("invalidated"),
      error: (error) => event.resolve(error.code),
    },
  );
  expect(subscription.page.results).toHaveLength(2);
  store.registry.unregisterIndexPackages("first");
  store.registry.registerIndexPackages({
    packageName: "second",
    indexes: { secondary },
  });
  await store.flush();
  notify();
  await expect(event.promise).resolves.toBe("INDEX_DENIED");
  subscription.unsubscribe();
  expect(stop).toHaveBeenCalledOnce();
}, 30000);

it.each(["unsubscribe", "abort"] as const)(
  "cancels an invalidation during an asynchronous read on %s",
  async (cancel) => {
    const { read, store, a } = await fixture();
    let notify = () => {};
    const stop = vi.fn();
    vi.spyOn(store, "watch").mockImplementation((fn) => {
      notify = fn;
      return stop;
    });
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<boolean>();
    let changed = false;
    const client = read({
      authorize(id) {
        if (!changed || id !== a) return true;
        entered.resolve();
        return release.promise;
      },
    });
    const controller = new AbortController();
    const invalidate = vi.fn();
    const error = vi.fn();
    const sub = await client.subscribeIndex(
      byLabel,
      { signal: controller.signal },
      { invalidate, error },
    );
    changed = true;
    notify();
    await entered.promise;
    notify();
    if (cancel === "unsubscribe") sub.unsubscribe();
    else controller.abort();
    expect(stop).toHaveBeenCalledOnce();
    release.resolve(false);
    notify();
    await store.flush();
    sub.unsubscribe();
    controller.abort();
    expect(stop).toHaveBeenCalledOnce();
    expect(invalidate).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  },
  30000,
);

it("ends a subscription before reading as a replacement account", async () => {
  const { read, store } = await fixture();
  let notify = () => {};
  vi.spyOn(store, "watch").mockImplementation((fn) => {
    notify = fn;
    return () => {
      notify = () => {};
    };
  });
  const subject = { address: "account-a" };
  const seen = new Set<string>();
  const client = read({
    subject,
    authorize: () => {
      seen.add(subject.address);
      return subject.address === "account-a";
    },
  });
  const event = Promise.withResolvers<string>();
  const subscription = await client.subscribeIndex(
    byLabel,
    {},
    {
      invalidate: () => event.resolve("invalidated"),
      error: (error) => event.resolve(error.code),
    },
  );
  subject.address = "account-b";
  notify();
  await expect(event.promise).resolves.toBe("INDEX_DENIED");
  expect([...seen]).toEqual(["account-a"]);
  subscription.unsubscribe();
});

it("treats a newly visible strict projection failure as a data-free invalidation", async () => {
  const { read, store, fail } = await fixture();
  let notify = () => {};
  vi.spyOn(store, "watch").mockImplementation((fn) => {
    notify = fn;
    return () => {
      notify = () => {};
    };
  });
  const event = Promise.withResolvers<string>();
  const subscription = await read({}).subscribeIndex(
    byLabel,
    { failOnProjectionError: true },
    {
      invalidate: () => event.resolve("invalidated"),
      error: (error) => event.resolve(error.code),
    },
  );
  await fail("failed");
  notify();
  await expect(event.promise).resolves.toBe("invalidated");
  subscription.unsubscribe();
});

it("invalidates at the first confirmed change even when later notifications keep arriving", async () => {
  const { read, store, a } = await fixture();
  let notify = () => {};
  vi.spyOn(store, "watch").mockImplementation((fn) => {
    notify = fn;
    return () => {
      notify = () => {};
    };
  });
  let visible = true;
  let checks = 0;
  const client = read({
    authorize: (id) => {
      if (visible || id !== a) return true;
      if (++checks <= 12) notify();
      return false;
    },
  });
  const event = Promise.withResolvers<void>();
  const sub = await client.subscribeIndex(
    byLabel,
    {},
    {
      invalidate: () => event.resolve(),
      error: event.reject,
    },
  );
  visible = false;
  notify();
  await event.promise;
  expect(sub.page.results).toHaveLength(2);
  expect(checks).toBeLessThan(12);
}, 30000);

it("screens host-denied documents before reading their body, including pending inputs", async () => {
  const { a, b, read, owner, store, generation } = await fixture();
  const client = read({ authorize: (id) => id !== a });
  const load = vi.spyOn(owner.documentView, "getMany");
  const assertVisible = async () => {
    const page = await client.queryIndex(byLabel, {
      limit: 1,
      consistency: "complete",
    });
    expect(page.results.map((row) => row.documentId)).toEqual([b]);
    const requested = load.mock.calls.flatMap(([ids]) => ids);
    expect(requested).toContain(b);
    expect(requested).not.toContain(a);
    load.mockClear();
  };
  try {
    await assertVisible();
    await store.database
      .updateTable("IndexInput")
      .set({ outcome: "pending" })
      .where("generation", "=", generation)
      .where("documentId", "=", a)
      .execute();
    await assertVisible();
  } finally {
    load.mockRestore();
  }
}, 30_000);

it("keeps pending visibility decisions separate when two inputs share a revision label", async () => {
  const { read, store, generation } = await fixture();
  const inputs = await store.database
    .selectFrom("IndexInput")
    .select("documentId")
    .where("generation", "=", generation)
    .orderBy("id")
    .execute();
  expect(inputs).toHaveLength(2);
  const [visible, withheld] = inputs;
  await store.database
    .updateTable("IndexInput")
    .set({ outcome: "pending", revision: "same-revision" })
    .where("generation", "=", generation)
    .execute();
  const client = read({ authorize: (id) => id !== withheld.documentId });
  const page = await client.queryIndex(byLabel, {
    consistency: "complete",
    timeoutMs: 2000,
  });
  expect(page.results.map((row) => row.documentId)).toEqual([
    visible.documentId,
  ]);
}, 20_000);

it("reports only a failure still visible at release after a policy revision", async () => {
  const { a, read, fail } = await fixture();
  await fail("failed");
  let checks = 0;
  let revision = 0;
  const client = read({
    authorizationRevision: () => revision,
    authorize: () => {
      const visible = revision === 0;
      if (++checks === 2) revision++;
      return visible;
    },
  });
  expect(
    await client.explainIndex(byLabel, {}, { documentId: a }),
  ).toMatchObject({ failure: null });
  expect(revision).toBe(1);
});

it("observes a failure introduced during final admission without attributing it to an unknown producer", async () => {
  const { a, read, fail, store, generation } = await fixture();
  let checks = 0;
  const client = read({
    async admit() {
      if (++checks === 3) await fail("failed");
      return true;
    },
  });
  const probe = { documentId: a };
  expect((await client.explainIndex(byLabel, {}, probe)).failure?.code).toBe(
    "PH-DM-INDEX-INPUT",
  );
  await store.database
    .updateTable("IndexInput")
    .set({ version: null, documentType: null })
    .where("generation", "=", generation)
    .where("documentId", "=", a)
    .execute();
  expect((await client.explainIndex(byLabel, {}, probe)).failure).toBeNull();
});

it("does not repeat a repaired projection failure after the final source check", async () => {
  const { a, read, fail, store, generation } = await fixture();
  await fail("failed");
  let checks = 0;
  const client = read({
    authorize: async () => {
      if (++checks === 2) {
        await store.database
          .updateTable("IndexInput")
          .set({ outcome: "published", failure: null })
          .where("generation", "=", generation)
          .where("documentId", "=", a)
          .execute();
      }
      return true;
    },
  });
  expect(
    await client.explainIndex(byLabel, {}, { documentId: a }),
  ).toMatchObject({ failure: null });
  expect(checks).toBeGreaterThanOrEqual(2);
});

it("explains the currently failing input without revealing withheld or invalid probes", async () => {
  const { a, b, read, fail } = await fixture();
  await fail("failed");
  const client = read({});
  expect(
    await client.explainIndex(byLabel, {}, { documentId: a }),
  ).toMatchObject({
    failure: { code: "PH-DM-INDEX-INPUT", repair: "correctInput" },
  });
  for (const documentId of [a, b, "missing"]) {
    expect(
      await read({ authorize: () => false }).explainIndex(
        byLabel,
        {},
        { documentId },
      ),
    ).toMatchObject({ failure: null });
  }
  for (const bad of [
    null,
    { documentId: "" },
    { documentId: a, arm: null },
    { documentId: a, extra: {} },
    { documentId: a, extra: () => 1 },
  ]) {
    await expect(
      client.explainIndex(byLabel, {}, bad as { documentId: string }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    await expect(
      read({ admit: () => false }).explainIndex(
        byLabel,
        {},
        bad as { documentId: string },
      ),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
  }
});

it("uses the caller's retained cut for an explanation without consuming the cursor", async () => {
  const { a, read, fail } = await fixture();
  const reader = read({});
  const first = await reader.queryIndex(byLabel, { snapshot: true, limit: 1 });
  expect(first.nextCursor).toBeTruthy();
  const options = { snapshot: true, limit: 1, cursor: first.nextCursor! };
  await fail("failed");
  expect(
    await reader.explainIndex(byLabel, {}, { documentId: a }),
  ).toMatchObject({ failure: { code: "PH-DM-INDEX-INPUT" } });
  expect(
    await reader.explainIndex(byLabel, options, { documentId: a }),
  ).toMatchObject({ failure: null });
  await expect(
    read({ binding: "second" }).explainIndex(byLabel, options),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  await expect(
    reader.explainIndex(byLabel, { ...options, direction: "desc" }),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  expect((await first.next!()).results).toHaveLength(1);
});

it("validates the same cursor and write evidence as a read when explaining", async () => {
  const { read, a, owner } = await fixture();
  const client = owner.read;
  const bad = { version: 1 as const, createdAtUtcIso: "", coordinates: [] };
  for (const [options, code] of [
    [{ consistencyToken: bad }, "INDEX_CAPABILITY_MISSING"],
    [{ consistencyToken: { ...bad, indexBarrier: " " } }, "INDEX_UNAVAILABLE"],
    [{ cursor: "unknown" }, "INDEX_CURSOR_STALE"],
  ] as const) {
    await expect(client.queryIndex(byLabel, options)).rejects.toMatchObject({
      code,
    });
    await expect(client.explainIndex(byLabel, options)).rejects.toMatchObject({
      code,
    });
  }
  const page = await client.queryIndex(byLabel, { limit: 1, snapshot: true });
  const edit = await owner.write.execute(a, "main", [
    Assignment.actions.updateTask({ label: "C", priority: 1 }),
  ]);
  const { token } = await edit.readable;
  await expect(
    read({}).explainIndex(byLabel, { consistencyToken: token }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  const options = {
    limit: 1,
    snapshot: true,
    cursor: page.nextCursor!,
    consistencyToken: token,
  };
  await expect(client.explainIndex(byLabel, options)).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  expect(
    await client.explainIndex(byLabel, { consistencyToken: token }),
  ).toMatchObject({ binding: "matched" });
});

it("rechecks visibility of pinned inputs and releases a stale position when explaining", async () => {
  const { a, read } = await fixture();
  let see = true;
  const reader = read({ authorize: (id) => see || id !== a });
  const page = await reader.queryIndex(byLabel, { limit: 1, snapshot: true });
  see = false;
  await expect(
    reader.explainIndex(byLabel, {
      limit: 1,
      snapshot: true,
      cursor: page.nextCursor!,
    }),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  see = true;
  await expect(page.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
});

it.each(["inspect", "explain", "query"] as const)(
  "stops %s when the reader binding changes during admission",
  async (operation) => {
    const { owner } = await fixture();
    let swap = true;
    const access = {
      subject: {},
      binding: "first",
      admit: () => {
        if (swap) {
          access.binding = "next";
          swap = false;
        }
        return true;
      },
      authorize: () => true,
      audience: () => true,
    };
    const reader = bindModelIndexes(owner.read, access);
    const call = () =>
      operation === "inspect"
        ? reader.inspectIndexes()
        : operation === "query"
          ? reader.queryIndex(byLabel)
          : reader.explainIndex(byLabel, {});
    await expect(call()).rejects.toMatchObject({ code: "INDEX_DENIED" });
    await expect(call()).resolves.toBeDefined();
  },
);

it.each(["explain", "query"] as const)(
  "keeps the next reader's cursor when %s loses its original binding",
  async (operation) => {
    const { owner } = await fixture();
    let change = false;
    const access = {
      subject: {},
      binding: "next",
      admit: () => {
        if (!change) return true;
        change = false;
        access.binding = "next";
        return false;
      },
      authorize: () => true,
      audience: () => true,
    };
    const client = bindModelIndexes(owner.read, access);
    const page = await client.queryIndex(byLabel, { limit: 1, snapshot: true });
    const options = { limit: 1, snapshot: true, cursor: page.nextCursor! };
    access.binding = "first";
    change = true;
    const request =
      operation === "query"
        ? client.queryIndex(byLabel, options)
        : client.explainIndex(byLabel, options);
    await expect(request).rejects.toMatchObject({ code: "INDEX_DENIED" });
    await expect(page.next!()).resolves.toMatchObject({
      results: [{ key: ["B"] }],
    });
  },
);

it("groups only unissued raw reads and still applies each caller's gate separately", async () => {
  const { a, b, read, owner } = await fixture();
  const context = trustedIndexContext(read({}));
  const open = (binding = context) =>
    prepare(binding, byLabel, captureRead(), new AbortController().signal);
  const [one, two, three, other] = await Promise.all([
    open(),
    open(),
    open(),
    open(trustedIndexContext(read({ binding: "unrelated" }))),
  ]);
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const original = owner.documentView.getMany.bind(owner.documentView);
  const loads = vi
    .spyOn(owner.documentView, "getMany")
    .mockImplementationOnce(async (...args) => {
      const docs = await original(...args);
      entered.resolve();
      await resume.promise;
      return docs;
    });
  const first = one.load([a]);
  await entered.promise;
  const second = two.load([a]);
  const third = three.load([a]);
  try {
    await other.load([a]);
    await one.load([b]);
    expect(loads).toHaveBeenCalledTimes(3);
  } finally {
    resume.resolve();
    await Promise.all([first, second, third]);
  }
  expect(loads).toHaveBeenCalledTimes(4);
  const gate = vi
    .spyOn(context.parts.readGate, "scopePredicate")
    .mockResolvedValueOnce(() => false)
    .mockResolvedValueOnce(() => true);
  const dep = byLabel.dependencies[0];
  expect(await two.permits(a, dep)).toBe(false);
  expect(await three.permits(a, dep)).toBe(true);
  expect(gate).toHaveBeenCalledTimes(2);
  expect(gate.mock.calls[0][0]).not.toBe(gate.mock.calls[1][0]);
  await (await open()).load([a]);
  expect(loads).toHaveBeenCalledTimes(5);
}, 30000);
