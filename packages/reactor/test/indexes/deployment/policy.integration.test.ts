import { bindIndexFlusher } from "../../../src/indexes/durability.js";
import { defineIndex, from } from "document-model";
import { afterEach, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type { InProcessReactorClientModule } from "../../../src/core/types.js";
import { createIndexAdmin } from "../../../src/indexes/admin.js";
import {
  compileCatalog,
  readIndexPackage,
} from "../../../src/indexes/catalog.js";
import { Journal } from "../recovery/authority.js";
import type {
  IndexHostPolicy,
  IndexStorageWithdrawal,
} from "../../../src/indexes/catalog.js";
import {
  IndexDeployments,
  retireUnclaimed,
} from "../../../src/indexes/deployment.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { Assignment, build } from "../fixture.js";

const { byLabel, byPriority } = Assignment.indexes;
const listing = defineIndex({
  name: "listing",
  sources: { item: from(byLabel, (hit) => ({ title: hit.key[0] })) },
  query: ({ db }) => db.selectFrom("item").select(["item.title"]),
  key: ["title"],
});
let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});

async function start(policy: IndexHostPolicy) {
  host = await build(
    new ReactorBuilder()
      .withIndexPolicy(policy)
      .withModelIndexes({ packageName: "school", indexes: { listing } }),
  );
  const store = modelIndexStore(host.documentView)!;
  for (let i = 0; i < 2; i++)
    await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
  await store.flush();
  const plan = store.identify(byLabel);
  return {
    host,
    store,
    db: store.database,
    plan,
    generation: (await store.serving(plan)).generation,
  };
}

it("still diagnoses an unknown field below a denied subtree", () => {
  expect(() =>
    compileCatalog([Assignment], [], {
      tenant: "school",
      revision: "1",
      restrictions: [
        {
          documentType: "test/assignment",
          version: 1,
          deny: [
            ["state", "global"],
            ["state", "global", "typo"],
          ],
        },
      ],
    }),
  ).toThrow("unknown path");
});

it("keeps unrelated version restrictions out of a model and its dependent plans", async () => {
  const { store, host } = await start({ tenant: "school", revision: "1" });
  const handles = [byLabel, listing] as const;
  const plans = () => handles.map((handle) => store.identify(handle));
  const generations = () =>
    Promise.all(
      plans().map(async (plan) => (await store.serving(plan)).generation),
    );
  const before = await generations();
  const page = await host.read.queryIndex(byLabel, {
    limit: 1,
    snapshot: true,
  });
  store.registry.registerIndexPackages({
    packageName: "foreign",
    indexRestrictions: [
      {
        documentType: "test/assignment",
        version: 2,
        deny: [["state", "global", "label"]],
      },
      {
        documentType: "test/other",
        version: 1,
        deny: [["state", "global", "label"]],
      },
    ],
  });
  await store.flush();
  expect(await generations()).toEqual(before);
  expect((await page.next!()).results).toHaveLength(1);
  store.registry.unregisterIndexPackages("foreign");
  await store.flush();
  expect(await generations()).toEqual(before);
}, 30000);

it("persists the restrictions and withdrawn grants before acknowledging a deployment", async () => {
  const { store, db, plan } = await start({ tenant: "school", revision: "1" });
  let persisted = false;
  bindIndexFlusher(db, {
    async flush() {
      const rules = await db
        .selectFrom("IndexRestrictionSet")
        .selectAll()
        .execute();
      const withdrawal = await db
        .selectFrom("IndexWithdrawal")
        .select("authority")
        .where("authority", "=", plan.authority!)
        .executeTakeFirst();
      if (rules.length && withdrawal) persisted = true;
    },
  });
  store.registry.registerIndexPackages({
    packageName: "restricted",
    indexRestrictions: [
      {
        documentType: "test/assignment",
        version: 1,
        deny: [["state", "global", "label"]],
      },
    ],
  });
  await store.flush();
  expect(persisted).toBe(true);
  expect(store.identify(listing).blocked).toBe("ACCESS");
});

it("retains approved restrictions during unload and isolates prohibited sources until a host policy change", async () => {
  let revision = "1";
  let update!: () => Promise<void>;
  const { store, host, plan, db } = await start({
    tenant: "school",
    get revision() {
      return revision;
    },
    onChange(listener) {
      update = listener;
      return () => {};
    },
  });
  const owner = "lab";
  const restrict = (deny: string[][]) => ({
    packageName: owner,
    indexRestrictions: [{ documentType: "test/assignment", version: 1, deny }],
  });
  const name = ["header", "name"];
  const label = ["state", "global", "label"];
  const { confidential } = Assignment.indexes;
  const first = restrict([name, label]);
  store.registry.registerIndexPackages(first);
  await store.flush();
  const blocked = async () => {
    for (const handle of [byLabel, listing]) {
      expect(store.identify(handle).blocked).toBe("ACCESS");
      await expect(host.read.queryIndex(handle)).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
    }
  };
  await blocked();
  const generation = async () =>
    (await store.serving(store.identify(confidential))).generation;
  const safe = await generation();
  const changed = restrict([label, name, label]);
  store.registry.replaceIndexPackages([first], [changed]);
  await store.flush();
  expect(await generation()).toEqual(safe);
  store.registry.unregisterIndexPackages(owner);
  await store.flush();
  await blocked();
  expect(await generation()).toEqual(safe);
  const pending = compileCatalog(
    [Assignment],
    [readIndexPackage("paused", { indexes: { listing } })!],
    { tenant: "school", revision: "1" },
    undefined,
    plan.deployment!.incarnation,
  );
  const delayed = [...pending.values()].find(
    (p) => p.handle.source === "package",
  )!;
  const peer = new IndexDeployments(db);
  try {
    await peer.reconcile([plan, delayed]);
    expect(peer.accepted(plan.binding)).toBe(false);
    expect(peer.accepted(delayed.binding)).toBe(false);
  } finally {
    await peer.release();
  }
  revision = "2";
  await update();
  await store.flush();
  expect((await host.read.queryIndex(byLabel)).results).toHaveLength(2);
  expect((await host.read.queryIndex(listing)).results).toHaveLength(2);
  revision = "1";
  await update();
  await store.flush();
  await blocked();
}, 30000);

it("holds a deployed generation while a selector or dependency is temporarily unavailable", async () => {
  const { store, db, plan, generation, host } = await start({
    tenant: "example",
    revision: "1",
  });
  const peer = new IndexDeployments(db);
  try {
    await peer.reconcile([plan]);
    store.registry.unregisterModules(Assignment.documentModel.global.id);
    await store.flush();
    for (const blocked of ["SELECTOR", "SOURCE"] as const) {
      await peer.reconcile([{ ...plan, blocked }]);
      expect(
        await db
          .selectFrom("IndexCatalog")
          .select("status")
          .where("generation", "=", generation)
          .executeTakeFirst(),
      ).toEqual({ status: "active" });
      expect(
        await db
          .selectFrom("IndexRoute")
          .select("generation")
          .where("generation", "=", generation)
          .execute(),
      ).toHaveLength(1);
    }
    await peer.reconcile([plan]);
    store.registry.registerModules(Assignment);
    await store.flush();
    expect((await store.serving(plan)).generation).toBe(generation);
    expect((await host.read.queryIndex(byLabel)).results).toHaveLength(2);
  } finally {
    await peer.release();
  }
}, 30000);

it("withdraws processing permission for a model and every dependent projection and requires fresh policy approval", async () => {
  let allowed = true;
  let revision = "1";
  let notify: (() => Promise<void>) | undefined;
  const policy: IndexHostPolicy = {
    tenant: "example",
    get revision() {
      return revision;
    },
    canProcess: (handle) => allowed || handle.name !== "byLabel",
    onChange: (listener) => {
      notify = listener;
      return () => {
        notify = undefined;
      };
    },
  };
  const { host, store, db, plan, generation } = await start(policy);
  const next = (
    await host.read.queryIndex(listing, { limit: 1, snapshot: true })
  ).next!;
  const dependent = (await store.serving(store.identify(listing))).generation;
  const other = (await store.serving(store.identify(byPriority))).generation;
  const peer = new IndexDeployments(db);
  try {
    await peer.reconcile([plan]);
    allowed = false;
    await notify?.();
    await store.flush();
    await expect(host.read.queryIndex(byLabel)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await expect(host.read.queryIndex(listing)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect((await store.serving(store.identify(byPriority))).generation).toBe(
      other,
    );
    const withdrawn = [generation, dependent];
    await vi.waitFor(
      async () => {
        for (const table of [
          "IndexCatalog",
          "IndexRoute",
          "IndexInput",
          "IndexEntry",
        ] as const) {
          expect(
            await db
              .selectFrom(table)
              .select("generation")
              .where("generation", "in", withdrawn)
              .execute(),
          ).toEqual([]);
        }
      },
      { timeout: 5000 },
    );
    allowed = true;
    await notify?.();
    await peer.reconcile([plan]);
    await store.flush();
    await expect(host.read.queryIndex(byLabel)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect(
      await db
        .selectFrom("IndexCatalog")
        .select("generation")
        .where("binding", "=", plan.binding)
        .execute(),
    ).toEqual([]);
    revision = "2";
    await notify?.();
    await store.flush();
    expect(
      (await host.read.queryIndex(listing, { snapshot: true })).results,
    ).toHaveLength(2);
    expect((await store.serving(store.identify(byLabel))).generation).not.toBe(
      generation,
    );
    await expect(next()).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  } finally {
    await peer.release();
  }
}, 30000);

it("detects a revoked processing grant on a regular wake even without a notifier", async () => {
  let allowed = true;
  const { host, store, db, generation } = await start({
    tenant: "example",
    revision: "1",
    canProcess: (handle) => allowed || handle.name !== "byLabel",
  });
  allowed = false;
  await store.flush();
  expect(
    await db
      .selectFrom("IndexRoute")
      .select("generation")
      .where("generation", "=", generation)
      .execute(),
  ).toEqual([]);
  await expect(host.read.queryIndex(listing)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  expect((await host.read.queryIndex(byPriority)).results).toHaveLength(2);
}, 30000);

it("disposes an unclaimed binding after a grace period but preserves a returning host", async () => {
  const { db, store, plan, generation } = await start({
    tenant: "example",
    revision: "1",
  });
  await store.shutdown();
  await retireUnclaimed(db, "example");
  const status = () =>
    db
      .selectFrom("IndexCatalog")
      .select("status")
      .where("generation", "=", generation)
      .executeTakeFirstOrThrow();
  expect((await status()).status).toBe("active");
  const age = () =>
    db
      .updateTable("IndexDeployment")
      .set({ idleSince: new Date(0) })
      .where("binding", "=", plan.binding)
      .execute();
  const peer = new IndexDeployments(db);
  await age();
  await peer.reconcile([plan]);
  await retireUnclaimed(db, "example");
  expect((await status()).status).toBe("active");
  await peer.release();
  await retireUnclaimed(db, "example");
  await age();
  await retireUnclaimed(db, "example");
  expect((await status()).status).toBe("suspended");
  expect(
    await db
      .selectFrom("IndexRoute")
      .selectAll()
      .where("generation", "=", generation)
      .execute(),
  ).toEqual([]);
}, 30000);

it("keeps the live catalog on conflicting package registration and commits a registration batch atomically", async () => {
  const { host, store } = await start({ tenant: "example", revision: "1" });
  const conflicting = defineIndex({
    name: "listing",
    sources: { record: from(byLabel, (hit) => ({ title: hit.key[0] })) },
    query: ({ db }) => db.selectFrom("record").select(["record.title"]),
    key: ["title"],
  });
  const before = store.registry.getIndexPackages();
  expect(() =>
    store.registry.registerIndexPackages(
      { packageName: "unrelated", indexes: { listing } },
      { packageName: "school", indexes: { listing: conflicting } },
    ),
  ).toThrow();
  expect(store.registry.getIndexPackages()).toEqual(before);
  await store.flush();
  expect((await host.read.queryIndex(listing)).results).toHaveLength(2);
}, 30000);

it("finishes unrelated admission without waiting for a background projection to drain", async () => {
  const { store, plan, generation } = await start({
    tenant: "example",
    revision: "1",
  });
  const resume = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const generations = store.generations.bind(store);
  vi.spyOn(store, "generations").mockImplementationOnce(async (item) => {
    started.resolve();
    await resume.promise;
    return generations(item);
  });
  try {
    store.registry.registerIndexPackages({
      packageName: "another",
      indexes: { listing },
    });
    const serving = store.serving(plan);
    await started.promise;
    await expect(
      Promise.race([
        serving.then((row) => row.generation),
        new Promise<"blocked">((resolve) =>
          setTimeout(() => resolve("blocked"), 750),
        ),
      ]),
    ).resolves.toBe(generation);
  } finally {
    resume.resolve();
    await store.flush();
  }
}, 30000);

it("retains a catalog notification delivered between compile and publication", async () => {
  let notify: (() => void) | undefined;
  const { store, host } = await start({
    tenant: "example",
    revision: "1",
    canProcess: () => {
      if (notify) {
        const send = notify;
        notify = undefined;
        queueMicrotask(send);
      }
      return true;
    },
  });
  notify = () => store.registry.unregisterIndexPackages("school");
  store.registry.registerIndexPackages({ packageName: "empty", indexes: {} });
  await store.flush();
  await expect(host.read.queryIndex(listing)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
}, 30000);

it("makes protected, revocable processing conditional on an independent journal", () => {
  const policy = {
    tenant: "example",
    revision: "1",
    recovery: new Journal().policy,
    canProcess: () => true,
  };
  expect(() => compileCatalog([Assignment], [], policy)).toThrow(
    /storageJournal/,
  );
  expect(() =>
    compileCatalog([Assignment], [], {
      ...policy,
      storageJournal: { record: async () => {}, confirm: async () => {} },
    }),
  ).not.toThrow();
});

it("fences before acknowledging withdrawn processing and tracks both durable journal steps", async () => {
  let allowed = true,
    recording = false,
    confirming = false;
  let notify: (() => Promise<void>) | undefined;
  const recorded = new Map<string, IndexStorageWithdrawal>();
  const confirmed = new Map<string, IndexStorageWithdrawal>();
  const policy: IndexHostPolicy = {
    tenant: "example",
    revision: "x",
    canProcess: (handle) => allowed || handle.name !== "byLabel",
    onChange: (listener) => {
      notify = listener;
      return () => {
        notify = undefined;
      };
    },
    storageJournal: {
      record(event) {
        if (!recording) throw new Error("offline");
        recorded.set(event.authority, event);
        return Promise.resolve();
      },
      confirm(event) {
        if (!confirming) throw new Error("not yet cleared");
        confirmed.set(event.authority, event);
        return Promise.resolve();
      },
    },
  };
  const { host, store, db, plan, generation } = await start(policy);
  const admin = createIndexAdmin(host.documentView, () => ({
    kind: "operator",
    actor: "tester",
    tenant: "example",
    listedAdmin: true,
    hostSession: false,
    permits: () => true,
  }));
  const other = (await store.serving(store.identify(byPriority))).generation;
  const dependent = store.identify(listing);
  const derived = (await store.serving(dependent)).generation;
  allowed = false;
  await expect(notify!()).rejects.toThrow();
  await expect(host.read.queryIndex(byLabel)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(host.read.queryIndex(listing)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  expect((await store.serving(store.identify(byPriority))).generation).toBe(
    other,
  );
  expect((await admin.status(byLabel)).storageWithdrawal).toBe("recording");
  expect(
    await db
      .selectFrom("IndexRoute")
      .select("generation")
      .where("generation", "in", [generation, derived])
      .execute(),
  ).toEqual([]);
  recording = true;
  await notify!();
  expect((await admin.status(byLabel)).storageWithdrawal).toBe("draining");
  for (const [owner, id] of [
    [plan, generation],
    [dependent, derived],
  ] as const) {
    expect(recorded.get(owner.authority!)).toEqual({
      authority: owner.authority,
      tenant: "example",
      policyRevision: "x",
      bindings: [owner.binding],
      generations: [id],
    });
  }
  expect(confirmed.size).toBe(0);
  confirming = true;
  store.wake();
  await vi.waitFor(
    async () => {
      expect(confirmed).toEqual(recorded);
      expect((await admin.status(byLabel)).storageWithdrawal).toBe("completed");
      expect((await admin.status(listing)).storageWithdrawal).toBe("completed");
    },
    { timeout: 7000 },
  );
  expect((await host.read.queryIndex(byPriority)).results).toHaveLength(2);
  expect(
    await db
      .selectFrom("IndexEntry")
      .select("generation")
      .where("generation", "in", [generation, derived])
      .execute(),
  ).toEqual([]);
}, 30_000);

it("binds a native module namespace of named index exports just like a generated package", async () => {
  const esm =
    "data:text/javascript," +
    encodeURIComponent("export const listing=" + JSON.stringify(listing));
  const indexes: unknown = await import(esm);
  const expected = readIndexPackage("school", { indexes: { listing } });
  expect(readIndexPackage("school", { indexes })).toEqual(expected);
  const hidden = vi.fn(() => listing);
  const accessor = Object.defineProperty({}, "listing", {
    enumerable: true,
    get: hidden,
  });
  expect(() => readIndexPackage("school", { indexes: accessor })).toThrow();
  expect(hidden).not.toHaveBeenCalled();
  expect(() =>
    readIndexPackage("school", {
      indexes: { listing, [Symbol("unexpected")]: 1 },
    }),
  ).toThrow();
  expect(() =>
    readIndexPackage("school", {
      indexes: { listing: { ...listing, [Symbol("nested")]: 1 } },
    }),
  ).toThrow();
});
