import { PGlite } from "@electric-sql/pglite";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { expect, it, onTestFinished, vi } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { Database } from "../../src/core/types.js";
import { createIndexAdmin } from "../../src/indexes/admin.js";
import type { IndexLocalPartition } from "../../src/indexes/catalog.js";
import { retireLocalIndexStore } from "../../src/indexes/local-retirement.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../../src/storage/migrations/migrator.js";
import { Assignment, build } from "./fixture.js";
import { Journal } from "./recovery/authority.js";

interface OpenOptions {
  local?: IndexLocalPartition;
  journal?: Journal;
}

async function approveEmptyStore(pg: PGlite, journal: Journal) {
  const db = new Kysely<Database>({
    dialect: new PGliteDialect(pg),
  });
  try {
    expect((await runMigrations(db)).error).toBeUndefined();
    await journal.approve(db.withSchema(REACTOR_SCHEMA), 0);
  } finally {
    await db.destroy();
  }
}

/** Reopen only the last filesystem sync. A graceful close would hide missing barriers. */
async function open({ local, journal }: OpenOptions = {}) {
  const pg = new PGlite();
  await pg.waitReady;
  if (journal) await approveEmptyStore(pg, journal);
  let durable: Blob;
  let fail = false;
  let capturing = true;
  pg.syncToFs = async () => {
    if (!capturing) return;
    if (fail) {
      fail = false;
      throw new Error("sync interrupted");
    }
    durable = await pg.dumpDataDir("none");
  };
  const host = await build(
    new ReactorBuilder()
      .withIndexPolicy({
        tenant: "default",
        revision: "1",
        local,
        recovery: journal?.policy,
      })
      .withGroupCommitPGlite({ pg, onUnrecoverable: () => {} }),
  );
  const module = host.reactorModule!;
  let shutdownStarted = false;
  const shutdown = () => {
    shutdownStarted = true;
    return module.shutdown();
  };
  onTestFinished(async () => {
    capturing = false;
    try {
      if (!shutdownStarted) await shutdown();
    } finally {
      await module.groupCommitStorage!.close();
    }
  });
  const store = modelIndexStore(host.documentView)!;
  await store.flush();
  const read = async <T>(
    inspect: (db: Kysely<Database>) => Promise<T>,
    image = durable,
  ) => {
    const copy = new PGlite({ loadDataDir: image });
    const db = new Kysely<Database>({ dialect: new PGliteDialect(copy) });
    try {
      return await inspect(db.withSchema(REACTOR_SCHEMA));
    } finally {
      await db.destroy();
      if (!copy.closed) await copy.close();
    }
  };
  return {
    host,
    store,
    module,
    read,
    shutdown,
    snapshot: () => durable,
    failNext: () => {
      fail = true;
    },
  };
}

it("persists the rebuild request and its final status and audit before reporting them", async () => {
  const { host, store, read, failNext } = await open();
  const admin = createIndexAdmin(host.documentView, () => ({
    tenant: "default",
    actor: "operator",
    kind: "operator",
    listedAdmin: true,
    hostSession: false,
    permits: () => true,
  }));
  const handle = Assignment.indexes.byLabel;
  const { generation } = await store.serving(store.identify(handle));
  const request = { generation, requestId: "rebuild" };
  const { operationId } = await admin.rebuild(handle, request);
  const operation = () =>
    read((db) =>
      db.selectFrom("IndexAction").select(["operationId", "outcome"]).execute(),
    );
  expect(await operation()).toMatchObject([{ operationId }]);
  await store.flush();
  expect(await admin.status(handle, { operationId })).toMatchObject({
    status: "completed",
  });
  expect(await operation()).toEqual([{ operationId, outcome: "completed" }]);
  expect(
    await read((db) =>
      db.selectFrom("IndexAudit").select("action").orderBy("action").execute(),
    ),
  ).toEqual([{ action: "rebuild" }, { action: "status" }]);
  failNext();
  await expect(admin.rebuild(handle, request)).rejects.toMatchObject({
    repair: "checkOutcome",
  });
  expect((await admin.rebuild(handle, request)).operationId).toBe(operationId);
});

it("persists the dedicated owner on admission and the retirement before disposal", async () => {
  const { module, read, failNext } = await open({
    local: {
      user: "owner",
      device: "desktop",
      incarnation: "first",
      session: "one",
      signal: new AbortController().signal,
      isCurrent: () => true,
      ready: () => true,
    },
  });
  const partition = () =>
    read((db) =>
      db.selectFrom("IndexLocalPartition").select("retired").execute(),
    );
  expect(await partition()).toEqual([{ retired: false }]);
  const handlers = {
    record: vi.fn(async () => {}),
    erase: vi.fn(async () => {
      expect(await partition()).toEqual([{ retired: true }]);
    }),
  };
  failNext();
  await expect(retireLocalIndexStore(module, handlers)).rejects.toThrow(
    "sync interrupted",
  );
  expect(handlers.erase).not.toHaveBeenCalled();
  await retireLocalIndexStore(module, handlers);
  expect(handlers.record).toHaveBeenCalledOnce();
  expect(handlers.erase).toHaveBeenCalledOnce();
});

it("persists protected receipts before write readiness and anchors a clean shutdown challenge", async () => {
  const journal = new Journal();
  const { host, shutdown, read } = await open({ journal });
  const { token } = await (
    await host.write.create(Assignment.utils.createDocument())
  ).written;
  expect(token.indexBarrier).toBeDefined();
  const recovery = () =>
    read((db) =>
      db
        .selectFrom("IndexRecovery")
        .select(["through", "state", "challenge"])
        .executeTakeFirstOrThrow(),
    );
  const owner = await recovery();
  expect(owner.state).toBe("active");
  expect(Number(owner.through)).toBe(journal.latestDecision);
  expect(
    await read((db) =>
      db
        .selectFrom("IndexBarrier")
        .select("confirmed")
        .where("reference", "=", token.indexBarrier!)
        .executeTakeFirst(),
    ),
  ).toEqual({ confirmed: true });
  await shutdown();
  expect(journal.challenge).toBeTruthy();
  expect(await recovery()).toMatchObject({
    state: "closed",
    challenge: journal.challenge,
  });
});

it("releases a protected writer without a challenge after a failed closing sync", async () => {
  const journal = new Journal();
  const { shutdown, failNext } = await open({ journal });
  failNext();
  await expect(shutdown()).rejects.toThrow("sync interrupted");
  expect(journal.challenge).toBeUndefined();
});

it("withholds write readiness when the journal accepted a write but its local receipt failed to sync", async () => {
  const journal = new Journal();
  const { host, read, failNext } = await open({ journal });
  journal.record = () => {
    failNext();
    return Promise.resolve();
  };
  const write = await host.write.create(Assignment.utils.createDocument());
  await expect(write.written).rejects.toThrow("may have committed");
  expect(journal.commits).toHaveLength(1);
  expect(
    await read((db) =>
      db.selectFrom("IndexRecoveryWrite").select("reference").execute(),
    ),
  ).toEqual([{ reference: journal.commits[0].reference }]);
});

it("persists the purge intent and tombstone before the corresponding journal calls", async () => {
  const journal = new Journal();
  const { host, module, read, snapshot, failNext } = await open({ journal });
  const { documentId } = await (
    await host.write.create(Assignment.utils.createDocument())
  ).readable;
  await (
    await host.write.deleteDocument(documentId)
  ).readable;
  let prepare: Blob | undefined;
  let confirm: Blob | undefined;
  journal.prepare = () => {
    prepare ??= snapshot();
    return Promise.resolve();
  };
  journal.confirm = () => {
    confirm ??= snapshot();
    return Promise.resolve();
  };
  const service = module.documentPurgeService;
  const [job] = await service.enqueuePurge([documentId], "request");
  await host.read.waitForJob(job.id);
  for (const [table, image] of [
    ["IndexErasureIntent", prepare],
    ["document_purges", confirm],
  ] as const) {
    expect(image).toBeDefined();
    expect(
      await read(
        (db) =>
          db
            .selectFrom(table)
            .select("requestId")
            .where("documentId", "=", documentId)
            .executeTakeFirst(),
        image,
      ),
    ).toEqual({ requestId: "request" });
  }
  await vi.waitUntil(() => service.erasureComplete(documentId), {
    timeout: 10000,
  });
  expect(
    await read((db) =>
      db.selectFrom("IndexErasure").select("documentId").execute(),
    ),
  ).toEqual([]);
  failNext();
  await expect(service.erasureConfirmed(documentId)).rejects.toThrow(
    "sync interrupted",
  );
  expect(await service.erasureConfirmed(documentId)).toBe(true);
});
