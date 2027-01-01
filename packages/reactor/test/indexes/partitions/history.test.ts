import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sealIndexPlan } from "document-model";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { expect, it } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type { Database } from "../../../src/core/types.js";
import { openIndexPartition } from "../../../src/indexes/partition.js";
import { bindModelIndexes } from "../../../src/indexes/client.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { getIndexAdmission } from "../../../src/indexes/recovery/index.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../../../src/storage/migrations/migrator.js";
import { Journal } from "../recovery/authority.js";
import { build } from "../fixture.js";
import {
  initialFactReceipt,
  nextFactReceipt,
  type ExternalFactAdapter,
  type ExternalFactChange,
} from "../../../src/indexes/history/index.js";
import {
  activity,
  create,
  cut,
  facts,
  fixture,
  permitted,
  policyFor,
  post,
} from "../../index-history/fixture.js";

function reader(host: Awaited<ReturnType<typeof fixture>>) {
  return bindModelIndexes(host.read, {
    subject: {},
    binding: "partition",
    admit: () => true,
    audience: () => true,
    authorize: () => true,
  });
}

it("retains erasure evidence for owned historical rows through release and revalidation", async ({
  onTestFinished,
}) => {
  const host = await fixture([activity]);
  onTestFinished(() => host.reactorModule!.shutdown());
  const local = await create(host);
  const replica = await create(host);
  await post(host, local, "local");
  await post(host, replica, "copy");
  const options = { cut, snapshot: true };
  const partition = await openIndexPartition(reader(host), activity, options);
  const read = () => partition.read([], (id) => id === local);
  const pinned = await read();
  const db = host.reactorModule!.database;
  await db
    .insertInto("IndexExportStore")
    .values({ tenant: "tenant" })
    .onConflict((oc) => oc.column("tenant").doNothing())
    .execute();
  const erase = (documentId: string) =>
    db
      .insertInto("IndexErasureIntent")
      .values({
        tenant: "tenant",
        documentId,
        requestId: "delete-" + documentId,
        attemptedAt: null,
        preparedAt: new Date(),
      })
      .execute();
  await erase(replica);
  const signal = new AbortController().signal;
  expect(await pinned.revalidate("snapshot", [], signal)).toBe(true);
  expect((await read()).inputs).toEqual(pinned.inputs);
  await erase(local);
  await expect(pinned.revalidate("snapshot", [], signal)).rejects.toMatchObject(
    { code: "INDEX_UNAVAILABLE" },
  );
  await expect(read()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
});

it("fences a historical partition on lease loss and serves only owned events on a restored store", async () => {
  const dir = await mkdtemp(join(tmpdir(), "index-partition-restore-"));
  try {
    await verifyRestoredPartition(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 60_000);

async function verifyRestoredPartition(dir: string) {
  const original = join(dir, "original");
  const backup = join(dir, "backup");
  const journal = new Journal();
  async function open(path: string) {
    const pg = new PGlite(path);
    const db = new Kysely<Database>({ dialect: new PGliteDialect(pg) });
    expect((await runMigrations(db)).error).toBeUndefined();
    if (!journal.proof) await journal.approve(db.withSchema(REACTOR_SCHEMA), 0);
    const host = await build(
      new ReactorBuilder()
        .withKysely(db)
        .withIndexPolicy({
          tenant: "tenant",
          revision: "1",
          history: policyFor([activity]),
          recovery: journal.policy,
          audience: () => true,
        })
        .withModelIndexes({
          packageName: "history-tests",
          indexes: { activity },
        }),
    );
    const store = modelIndexStore(host.documentView)!;
    await store.flush();
    return {
      host,
      store,
      incarnation: getIndexAdmission(store.database)!.incarnation,
      partition: () =>
        openIndexPartition(reader(host), activity, { cut, snapshot: true }),
      async close() {
        await host.reactorModule!.shutdown();
        if (!pg.closed) await pg.close();
      },
    };
  }
  const first = await open(original);
  async function beforeRestore() {
    try {
      const local = await create(first.host);
      const replica = await create(first.host);
      await post(first.host, local, "owned");
      await post(first.host, replica, "replica");
      await first.store.flush();
      await journal.approve(first.store.database, journal.latestDecision);
      const partition = await first.partition();
      const read = () => partition.read([], (id) => id === local);
      const pinned = await read();
      expect(pinned.inputs).toMatchObject([
        { documentId: local, contribution: { columns: { label: "owned" } } },
      ]);
      const signal = new AbortController().signal;
      expect(await pinned.revalidate("snapshot", [], signal)).toBe(true);
      const { nextCursor } = await reader(first.host).queryIndex(activity, {
        cut,
        snapshot: true,
        limit: 1,
      });
      expect(nextCursor).toBeTruthy();
      journal.controller!.abort();
      await expect(
        pinned.revalidate("snapshot", [], signal),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      await expect(read()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      return {
        local,
        pinned,
        signal,
        nextCursor,
        generation: partition.generation,
      };
    } finally {
      await first.close();
    }
  }
  const previous = await beforeRestore();
  await cp(original, backup, { recursive: true });
  const restored = await open(backup);
  try {
    expect(restored.incarnation).not.toBe(first.incarnation);
    const partition = await restored.partition();
    expect(partition.generation).not.toBe(previous.generation);
    const fresh = await partition.read([], (id) => id === previous.local);
    expect(fresh.inputs).toEqual(previous.pinned.inputs);
    expect(await fresh.revalidate("snapshot", [], previous.signal)).toBe(true);
    await expect(
      reader(restored.host).queryIndex(activity, {
        cut,
        snapshot: true,
        limit: 1,
        cursor: previous.nextCursor,
      }),
    ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
    await expect(
      previous.pinned.revalidate("snapshot", [], previous.signal),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  } finally {
    await restored.close();
  }
}

it("filters replica streams before replay, authorization and query row limits", async ({
  onTestFinished,
}) => {
  const events = sealIndexPlan({ ...activity, limits: { maxRows: 1 } });
  const visited = new Set<string>();
  const history = policyFor([events], {
    authorize(request) {
      visited.add(request.position.documentId);
      return permitted(request);
    },
  });
  const host = await fixture([events], history);
  onTestFinished(() => host.reactorModule!.shutdown());
  const documents: string[] = [];
  for (let i = 0; i < 65; i++) documents.push(await create(host));
  const ordered = await host
    .reactorModule!.database.selectFrom("DocumentSnapshot")
    .select("documentId")
    .where("scope", "=", "header")
    .where("documentId", "in", documents)
    .orderBy("documentId")
    .execute();
  expect(ordered).toHaveLength(65);
  const local = ordered[64].documentId;
  const replica = ordered[0].documentId;
  await post(host, local, "local");
  await post(host, replica, "copy");
  const options = { cut, snapshot: true };
  const partition = await openIndexPartition(reader(host), events, options);
  const owned = new Set([local]);
  const read = () => partition.read([], (id) => owned.has(id));
  const pinned = await read();
  expect(pinned.inputs).toMatchObject([
    { documentId: local, contribution: { columns: { label: "local" } } },
  ]);
  expect(visited).toEqual(owned);
  await post(host, replica, "unowned change");
  const signal = new AbortController().signal;
  expect(await pinned.revalidate("snapshot", [], signal)).toBe(true);
  expect(await pinned.revalidate("live", [], signal)).toBe(true);
  expect(visited).toEqual(owned);
  owned.delete(local);
  expect(await pinned.revalidate("snapshot", [], signal)).toBe(false);
  expect((await read()).inputs).toEqual([]);
  owned.add(replica);
  await expect(read()).rejects.toMatchObject({ code: "INDEX_LIMIT" });
});

it("keeps the complete external feed but asks for disclosure of owned facts only", async ({
  onTestFinished,
}) => {
  const changes: ExternalFactChange[] = [];
  const visited = new Set<string>();
  const incarnation = "certified-facts";
  const receipt = (through: number) =>
    changes
      .slice(0, through)
      .reduce(
        nextFactReceipt,
        initialFactReceipt("tenant", "main", "hours", 1, incarnation),
      );
  const adapter: ExternalFactAdapter = {
    name: "hours",
    version: 1,
    revision: "calendar-1",
    read: ({ after, limit }) =>
      Promise.resolve({
        incarnation,
        previous: receipt(after),
        changes: changes.slice(after, after + limit),
      }),
    verify: (request) => request.cut.receipt === receipt(request.cut.through),
    authorize({ documentId }) {
      visited.add(documentId);
      return "allow";
    },
    erase: (request) =>
      Promise.resolve({
        request,
        durable: true,
        replayFenced: true,
        receipt: "deleted",
      }),
  };
  const policy = policyFor([facts], {
    adapters: [adapter],
    resolveCut: (request) => ({
      id: "cut",
      policyCut: "auth",
      origin: request.origin,
      through: request.settledThrough,
      facts: {
        f: {
          incarnation,
          through: changes.length,
          receipt: receipt(changes.length),
        },
      },
      revalidate: (signal) => !signal.aborted,
    }),
  });
  const host = await fixture([facts], policy);
  onTestFinished(() => host.reactorModule!.shutdown());
  const local = await create(host);
  const replica = await create(host);
  for (const documentId of [local, replica]) {
    const sequence = changes.length + 1;
    changes.push({
      kind: "put",
      sequence,
      documentId,
      factId: String(sequence),
      revision: 1,
      fields: { hours: sequence, category: "billing" },
    });
  }
  const options = { cut, snapshot: true };
  const partition = await openIndexPartition(reader(host), facts, options);
  let owner = local;
  const read = () => partition.read([], (id) => id === owner);
  const first = await read();
  expect(first.inputs).toMatchObject([
    { documentId: local, contribution: { columns: { hours: 1 } } },
  ]);
  expect(visited).toEqual(new Set([local]));
  const signal = new AbortController().signal;
  expect(await first.revalidate("snapshot", [], signal)).toBe(true);
  expect(visited).toEqual(new Set([local]));
  owner = replica;
  visited.clear();
  expect(await first.revalidate("snapshot", [], signal)).toBe(false);
  expect((await read()).inputs).toMatchObject([
    { documentId: replica, contribution: { columns: { hours: 2 } } },
  ]);
  expect(visited).toEqual(new Set([replica]));
});
