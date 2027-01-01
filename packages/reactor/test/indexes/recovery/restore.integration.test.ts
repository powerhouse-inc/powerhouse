import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Kysely, sql } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { expect, expectTypeOf, it, vi } from "vitest";
import {
  finalizePGliteIndexMigration,
  HardenedPGliteDialect,
  type PGliteSession,
  PGliteSessionError,
} from "../../../index.js";
import { authSubjectFromSigner } from "../../../src/decision/auth-subject.js";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../../src/core/reactor-client-builder.js";
import type {
  Database,
  InProcessReactorClientModule,
} from "../../../src/core/types.js";
import { createEmptyConsistencyToken } from "../../../src/executor/util.js";
import { resolveIndexBarrier } from "../../../src/indexes/barrier.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import {
  admitIndexStore,
  getIndexAdmission,
  type IndexRecoveryContext,
} from "../../../src/indexes/recovery/index.js";
import { KyselyDocumentPurger } from "../../../src/storage/kysely/document-purger.js";
import type { Database as StorageDatabase } from "../../../src/storage/kysely/types.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../../../src/storage/migrations/migrator.js";
import { TestP256Signer } from "../../utils/p256-signer.js";
import { Assignment } from "../fixture.js";
import { Journal } from "./authority.js";

it("requires an offline session to move the transaction clock and releases it afterwards", async ({
  onTestFinished,
}) => {
  expectTypeOf(finalizePGliteIndexMigration)
    .parameter(0)
    .toEqualTypeOf<PGliteSession>();
  const pg = new PGlite();
  onTestFinished(() => pg.close());
  await finalizePGliteIndexMigration(pg);
  const owner = new Kysely<Database>({
    dialect: new HardenedPGliteDialect(pg),
  });
  onTestFinished(() => owner.destroy());
  await sql`select 1`.execute(owner);
  await expect(finalizePGliteIndexMigration(pg)).rejects.toBeInstanceOf(
    PGliteSessionError,
  );
  await sql`select 1`.execute(owner);
  await owner.destroy();
  await finalizePGliteIndexMigration(pg);
  await finalizePGliteIndexMigration(pg);
  expect(pg.closed).toBe(false);
});

it("leaves work on a busy PGlite session for its caller to finish", async ({
  onTestFinished,
}) => {
  const pg = new PGlite();
  onTestFinished(() => pg.close());
  const refused = () =>
    expect(finalizePGliteIndexMigration(pg)).rejects.toBeInstanceOf(
      PGliteSessionError,
    );
  await pg.exec("create temp table pending (id integer)");
  for (const begin of ["begin", "start transaction"]) {
    await pg.exec(`${begin}; insert into pending values (1)`);
    await refused();
    expect((await pg.query("select * from pending")).rows).toEqual([{ id: 1 }]);
    await pg.exec("rollback");
    expect((await pg.query("select * from pending")).rows).toEqual([]);
  }

  await pg.exec("begin");
  await expect(pg.query("select 1 / 0")).rejects.toMatchObject({
    code: "22012",
  });
  await refused();
  await expect(pg.query("select 1")).rejects.toMatchObject({ code: "25P02" });
  await pg.exec("rollback");

  await pg.transaction(async (tx) => {
    await refused();
    await tx.query("select 1");
  });
  const db = new Kysely<Database>({ dialect: new PGliteDialect(pg) });
  onTestFinished(() => db.destroy());
  const cancel = new Error("cancel");
  await expect(
    db.transaction().execute(async (trx) => {
      await sql`insert into pending values (2)`.execute(trx);
      await refused();
      await sql`insert into pending values (3)`.execute(trx);
      throw cancel;
    }),
  ).rejects.toBe(cancel);
  expect((await pg.query("select * from pending")).rows).toEqual([]);
  await finalizePGliteIndexMigration(pg);
});

it("requires a verified idle status before running migration SQL", async () => {
  const pg = {
    isInTransaction: () => false,
    query: vi.fn(),
    exec: vi.fn(),
  };
  await expect(finalizePGliteIndexMigration(pg)).rejects.toBeInstanceOf(
    PGliteSessionError,
  );
  await expect(
    finalizePGliteIndexMigration({
      ...pg,
      execProtocol: () => Promise.resolve({ messages: [] }),
    }),
  ).rejects.toBeInstanceOf(PGliteSessionError);
  expect(pg.query).not.toHaveBeenCalled();
  expect(pg.exec).not.toHaveBeenCalled();
});

async function open(
  path: string,
  journal: Journal,
  signer: InProcessReactorClientModule["signer"],
  jobTimeoutMs?: number,
) {
  const pg = new PGlite(path);
  const db = new Kysely<Database>({ dialect: new PGliteDialect(pg) });
  expect((await runMigrations(db)).error).toBeUndefined();
  const source = db.withSchema(REACTOR_SCHEMA);
  if (!journal.proof) await journal.approve(source, 0);
  const builder = new ReactorBuilder()
    .withKysely(db)
    .withIndexPolicy({
      tenant: "west",
      revision: "1",
      recovery: journal.policy,
    })
    .withDocumentModelSources([Assignment]);
  if (jobTimeoutMs) builder.withExecutorConfig({ jobTimeoutMs });
  const host = await new ReactorClientBuilder()
    .withReactorBuilder(builder)
    .withSigner(signer)
    .buildModule();
  const store = modelIndexStore(host.documentView)!;
  await store.flush();
  return {
    host,
    store,
    db: store.database,
    admission: getIndexAdmission(store.database)!,
    async close() {
      await host.reactorModule!.shutdown();
      if (!pg.closed) await pg.close();
    },
  };
}

async function approvedChanges(
  db: Kysely<Database>,
  retained: string,
  purged: string,
) {
  const operations = await db.selectFrom("Operation").selectAll().execute();
  const log = await db
    .selectFrom("operation_index_operations")
    .selectAll()
    .execute();
  const views = await db.selectFrom("DocumentSnapshot").selectAll().execute();
  const identities = await db.selectFrom("WriteIdentity").selectAll().execute();
  const collections = await db
    .selectFrom("document_collections")
    .selectAll()
    .execute();
  const cursors = await db.selectFrom("ViewState").selectAll().execute();
  const marker = await db
    .selectFrom("document_purges")
    .selectAll()
    .where("documentId", "=", purged)
    .executeTakeFirstOrThrow();
  return async (context: IndexRecoveryContext) => {
    expect(context.rotated).toBe(true);
    await context.restore([retained, purged], async (trx) => {
      const purger = new KyselyDocumentPurger(
        trx as unknown as Kysely<StorageDatabase>,
      );
      await purger.deleteRows(purged);
      const enrolled = await trx
        .selectFrom("IndexExportStore")
        .select("tenant")
        .execute();
      if (enrolled.length)
        await trx
          .insertInto("IndexErasureIntent")
          .values(
            enrolled.map(({ tenant }) => ({
              tenant,
              documentId: purged,
              requestId: marker.requestId,
              attemptedAt: new Date(),
              preparedAt: new Date(),
            })),
          )
          .onConflict((c) => c.columns(["documentId", "tenant"]).doNothing())
          .execute();
      await trx
        .insertInto("document_purges")
        .values({
          ...marker,
          ordinal: Number(marker.ordinal),
          removedRows: JSON.stringify(marker.removedRows),
        })
        .onConflict((c) => c.column("documentId").doNothing())
        .execute();
      for (const table of [
        "Operation",
        "operation_index_operations",
        "DocumentSnapshot",
        "WriteIdentity",
        "document_collections",
      ] as const) {
        await trx
          .deleteFrom(table)
          .where("documentId", "in", [retained, purged])
          .execute();
      }
      await trx.insertInto("Operation").values(operations).execute();
      await trx.insertInto("operation_index_operations").values(log).execute();
      await trx.insertInto("DocumentSnapshot").values(views).execute();
      await trx.insertInto("WriteIdentity").values(identities).execute();
      if (collections.length)
        await trx
          .insertInto("document_collections")
          .values(collections)
          .execute();
      for (const cursor of cursors) {
        await trx
          .updateTable("ViewState")
          .set(cursor)
          .where("readModelId", "=", cursor.readModelId)
          .execute();
      }
      await sql`select setval(pg_get_serial_sequence('reactor."Operation"','id'),max(id),true) from reactor."Operation"`.execute(
        trx,
      );
      await sql`select setval(pg_get_serial_sequence('reactor.operation_index_operations','ordinal'),max(ordinal),true)
        from reactor.operation_index_operations`.execute(trx);
    });
  };
}

it("recovers an acknowledged write and purge outside a disk backup before exposing new generations, rejects old credentials and fences a late writer", async () => {
  const directory = await mkdtemp(join(tmpdir(), "index-restore-"));
  const path = join(directory, "original");
  const rolledBack = join(directory, "backup");
  const journal = new Journal();
  const signer = (await TestP256Signer.create()).asISigner();
  const subject = authSubjectFromSigner(signer);
  const index = Assignment.indexes.byLabel;
  try {
    const first = await open(path, journal, signer);
    const add = async (label: string) => {
      const { documentId } = await (
        await first.host.write.create(Assignment.utils.createDocument())
      ).readable;
      return (
        await first.host.write.execute(documentId, "main", [
          Assignment.actions.updateTask({ label, priority: 5 }),
        ])
      ).readable;
    };
    const before = await add("before");
    const erased = await add("purged");
    await first.store.flush();
    const generation = (await first.store.serving(first.store.identify(index)))
      .generation;
    const cursor = (
      await first.host.read.queryIndex(index, { snapshot: true, limit: 1 })
    ).nextCursor!;
    expect(cursor).toBeTruthy();
    await journal.approve(first.db, 5);
    await first.close();
    await cp(path, rolledBack, { recursive: true });

    const second = await open(path, journal, signer);
    expect(second.admission.incarnation).toBe(first.admission.incarnation);
    expect(
      await resolveIndexBarrier(second.db, before.token, subject),
    ).not.toHaveLength(0);
    const retained = before.documentId;
    const purged = erased.documentId;
    const after = await (
      await second.host.write.execute(retained, "main", [
        Assignment.actions.updateTask({ label: "acknowledged", priority: 6 }),
      ])
    ).readable;
    await (
      await second.host.write.deleteDocument(purged)
    ).readable;
    const [purgeJob] =
      await second.host.reactorModule!.documentPurgeService.enqueuePurge(
        [purged],
        "purge-1",
      );
    await vi.waitUntil(
      () =>
        second.db
          .selectFrom("document_purges")
          .select("documentId")
          .where("documentId", "=", purged)
          .executeTakeFirst(),
      { timeout: 12_000 },
    );
    await second.host.read.waitForJob(purgeJob.id);
    await second.store.flush();
    await journal.approve(second.db, 7);
    const recover = await approvedChanges(second.db, retained, purged);
    await second.close();

    const copy = new PGlite(rolledBack);
    const backup = new Kysely<Database>({
      dialect: new PGliteDialect(copy),
    }).withSchema(REACTOR_SCHEMA);
    await expect(admitIndexStore(backup, "west")).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await expect(
      admitIndexStore(backup, "west", journal.policy),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    await backup.destroy();
    if (!copy.closed) await copy.close();

    journal.restore = recover;
    const restored = await open(rolledBack, journal, signer);
    try {
      expect(restored.admission.incarnation).not.toBe(
        first.admission.incarnation,
      );
      expect(
        (await restored.store.serving(restored.store.identify(index)))
          .generation,
      ).not.toBe(generation);
      for (const old of [before.token, after.token]) {
        await expect(
          resolveIndexBarrier(restored.db, old, subject),
        ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      }
      await expect(
        restored.host.read.queryIndex(index, {
          snapshot: true,
          limit: 1,
          cursor,
        }),
      ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
      expect(
        (
          await restored.host.read.queryIndex(index, {
            consistency: "complete",
          })
        ).results,
      ).toMatchObject([
        { documentId: retained, key: ["acknowledged"], value: { priority: 6 } },
      ]);
      expect(
        await restored.db
          .selectFrom("DocumentSnapshot")
          .select("id")
          .where("documentId", "=", purged)
          .execute(),
      ).toEqual([]);
      const handle = await restored.host.write.execute(retained, "main", [
        Assignment.actions.updateTask({ label: "next", priority: 7 }),
      ]);
      const latest = await handle.readable;
      expect(
        await resolveIndexBarrier(restored.db, latest.token, subject),
      ).not.toHaveLength(0);
      journal.controller!.abort();
      await expect(
        resolveIndexBarrier(restored.db, latest.token, subject),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      const stale = await restored.host.write.execute(retained, "main", [
        Assignment.actions.updateTask({ label: "stale", priority: 1 }),
      ]);
      await expect(stale.readable).rejects.toThrow();
      expect(
        await restored.db
          .selectFrom("DocumentSnapshot")
          .select("content")
          .where("documentId", "=", retained)
          .where("scope", "=", "global")
          .executeTakeFirstOrThrow(),
      ).toMatchObject({ content: { label: "next", priority: 7 } });
    } finally {
      await restored.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 45_000);

it("holds a protected purge receipt until the external journal confirms without occupying the store connection", async () => {
  const directory = await mkdtemp(join(tmpdir(), "index-confirm-"));
  const journal = new Journal();
  const active = await open(
    directory,
    journal,
    (await TestP256Signer.create()).asISigner(),
  );
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  journal.confirm = async () => blocked;
  try {
    const { host, db } = active;
    const { documentId } = await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
    await (
      await host.write.deleteDocument(documentId)
    ).readable;
    const service = host.reactorModule!.documentPurgeService;
    const [job] = await service.enqueuePurge([documentId], "held-confirm");
    await vi.waitUntil(
      () =>
        journal.erasures.includes("confirm " + documentId + " held-confirm"),
      { timeout: 8_000 },
    );
    const pending = () =>
      db
        .selectFrom("IndexErasureReceipt")
        .selectAll()
        .where("tenant", "=", "west")
        .where("documentId", "=", documentId)
        .executeTakeFirst();
    expect(await pending()).toMatchObject({
      providers: false,
      recovery: true,
      requestId: "held-confirm",
      confirmedAt: null,
      completedAt: null,
    });
    expect(
      await db
        .selectFrom("document_purges")
        .select("requestId")
        .where("documentId", "=", documentId)
        .executeTakeFirstOrThrow(),
    ).toEqual({ requestId: "held-confirm" });
    expect(await service.erasureConfirmed(documentId)).toBe(false);
    expect(journal.erasures).toEqual([
      "prepare " + documentId + " held-confirm",
      "confirm " + documentId + " held-confirm",
    ]);
    const state = await host.reactor.getJobStatus(job.id);
    expect(["PENDING", "RUNNING"]).toContain(state.status);
    release();
    await vi.waitUntil(() => service.erasureConfirmed(documentId), {
      timeout: 8_000,
    });
    await vi.waitUntil(() => service.erasureComplete(documentId), {
      timeout: 8_000,
    });
    expect(await pending()).toBeUndefined();
    expect(
      await db
        .selectFrom("IndexErasure")
        .select("documentId")
        .where("documentId", "=", documentId)
        .executeTakeFirst(),
    ).toBeUndefined();
  } finally {
    release();
    await active.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);

it.each(["confirmed", "refused", "timeout"])(
  "withholds the write handle, job status and durable proof until external confirmation (%s)",
  async (decision) => {
    const directory = await mkdtemp(join(tmpdir(), "index-write-confirm-"));
    const journal = new Journal();
    const signer = (await TestP256Signer.create()).asISigner();
    const subject = authSubjectFromSigner(signer);
    const active = await open(
      directory,
      journal,
      signer,
      decision === "timeout" ? 1200 : undefined,
    );
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let recording: AbortSignal | undefined;
    journal.record = async (_commit, signal) => {
      recording = signal;
      await blocked;
      if (decision === "refused") throw new Error("Journal offline");
    };
    try {
      const { host, db, admission } = active;
      const document = Assignment.utils.createDocument();
      const creating = host.write.create(document);
      await vi.waitUntil(() => journal.commits.length === 1, { timeout: 8000 });
      const [commit] = journal.commits;
      const { jobId } = commit;
      const rows = () =>
        db
          .selectFrom("operation_index_operations")
          .select("ordinal")
          .where("documentId", "=", document.header.id)
          .orderBy("ordinal")
          .execute();
      const accepted = (await rows()).map(({ ordinal }) => Number(ordinal));
      expect(accepted.length).toBeGreaterThan(0);
      expect(commit).toMatchObject({
        tenant: "west",
        writer: admission.writer,
        store: journal.storeId,
        incarnation: admission.incarnation,
        jobId,
        ordinals: accepted,
      });
      const pending = () =>
        db
          .selectFrom("IndexRecoveryWrite")
          .selectAll()
          .where("jobId", "=", jobId)
          .executeTakeFirst();
      expect(await pending()).toMatchObject({
        reference: commit.reference,
        writer: admission.writer,
      });
      const proof = () =>
        db
          .selectFrom("IndexBarrier")
          .select(["reference", "confirmed"])
          .where("jobId", "=", jobId)
          .executeTakeFirstOrThrow();
      const receipt = await proof();
      const token = {
        ...createEmptyConsistencyToken(),
        indexBarrier: receipt.reference,
      };
      const unconfirmed = async (expected: "RUNNING" | "FAILED") => {
        expect(await proof()).toEqual({ ...receipt, confirmed: false });
        await expect(
          resolveIndexBarrier(db, token, subject),
        ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
        for (const client of [host.read, host.reactor]) {
          const status = await client.getJobStatus(jobId);
          expect(status.status).toBe(expected);
          expect(status.result).toBeUndefined();
          expect(status.consistencyToken.indexBarrier).toBeUndefined();
        }
      };
      await unconfirmed("RUNNING");
      await expect(
        host.read.waitForJob(jobId, AbortSignal.timeout(25)),
      ).rejects.toThrow("aborted");
      if (decision === "timeout") {
        await vi.waitUntil(() => recording?.aborted, { timeout: 8000 });
        expect(admission.isCurrent()).toBe(false);
      }
      release();
      const create = await creating;
      expect(create.jobId).toBe(jobId);
      if (decision === "confirmed") {
        const [written, readable, settled] = await Promise.all([
          create.written,
          create.readable,
          host.read.waitForJob(jobId),
        ]);
        expect(written.token.indexBarrier).toBe(receipt.reference);
        expect(readable.token.indexBarrier).toBe(receipt.reference);
        expect(settled.consistencyToken.indexBarrier).toBe(receipt.reference);
        expect(await pending()).toBeUndefined();
        expect((await proof()).confirmed).toBe(true);
        expect(
          (await resolveIndexBarrier(db, token, subject)).map(
            (item) => item.ordinal,
          ),
        ).toEqual(accepted);
      } else {
        await vi.waitUntil(() => !admission.isCurrent(), { timeout: 8000 });
        await unconfirmed("FAILED");
        await expect(create.written).rejects.toThrow("may have committed");
        await expect(create.readable).rejects.toThrow("may have committed");
        const failed = await host.read.waitForJob(jobId);
        expect(failed).toMatchObject({
          status: "FAILED",
          error: { name: "IndexWriteUnconfirmedError" },
        });
        expect(failed.consistencyToken.indexBarrier).toBeUndefined();
        expect(await pending()).toMatchObject({ reference: commit.reference });
        await expect(
          host.read.queryIndex(Assignment.indexes.byLabel, {}),
        ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      }
      expect(journal.commits).toHaveLength(1);
      expect((await rows()).map(({ ordinal }) => Number(ordinal))).toEqual(
        accepted,
      );
    } finally {
      release();
      await active.close();
      await rm(directory, { recursive: true, force: true });
    }
  },
  30_000,
);
