import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { Kysely, sql, PostgresDialect } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { expect, it, vi } from "vitest";
import { createIndexAdmin, ReactorBuilder } from "../../index.js";
import type { Database } from "../../src/core/types.js";
import { runMigrations } from "../../src/storage/migrations/migrator.js";
import {
  advanceIndexRetry,
  admitRetry,
  lockRetryAdmission,
} from "../../src/indexes/admin-retry.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { advanceRetirement } from "../../src/indexes/retirement.js";
import { Assignment, build } from "./fixture.js";

const handle = Assignment.indexes.byLabel;
async function fixture(n: number, directory?: string) {
  const pg = new PGlite(directory);
  const host = await build(
    new ReactorBuilder().withKysely(
      new Kysely<Database>({ dialect: new PGliteDialect(pg) }),
    ),
  );
  const store = modelIndexStore(host.documentView)!;
  const db = store.database;
  let authorized = true;
  const admin = createIndexAdmin(host.documentView, () => ({
    tenant: "default",
    actor: "private operator",
    kind: "operator",
    listedAdmin: true,
    hostSession: false,
    permits: (_, id) => authorized && id[2] === "byLabel",
  }));
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(
      (
        await (
          await host.write.create(Assignment.utils.createDocument())
        ).readable
      ).documentId,
    );
  }
  await store.flush();
  const plan = store.identify(handle);
  const { generation } = await store.serving(plan);
  const inputs = db
    .selectFrom("IndexInput")
    .where("generation", "=", generation);
  const rows = await inputs
    .select(["id", "documentId", "workRef"])
    .orderBy("id")
    .execute();
  const advance = () =>
    advanceIndexRetry(db, plan, generation, () => store.current(plan));
  const status = (operationId: string) => admin.status(handle, { operationId });
  const counts = async () =>
    await inputs
      .select([
        sql<number>`count(*) filter(where outcome='pending')::integer`.as(
          "pending",
        ),
        sql<number>`count(*) filter(where outcome='unknown')::integer`.as(
          "unknown",
        ),
      ])
      .executeTakeFirstOrThrow();
  const mark = () =>
    db
      .updateTable("IndexInput")
      .set({ outcome: "unknown", failure: "private diagnostic" })
      .where("generation", "=", generation)
      .execute();
  const stop = async () => {
    await host.reactorModule!.shutdown();
    if (!pg.closed) await pg.close();
  };
  return {
    host,
    store,
    db,
    plan,
    generation,
    ids,
    rows,
    advance,
    status,
    admin,
    mark,
    counts,
    stop,
    deny: () => {
      authorized = false;
    },
  };
}

it("durably retries 32 at a time, rolls back an interrupted page, resumes after restart and coalesces anonymous results", async () => {
  const directory = await mkdtemp(join(tmpdir(), "index-admin-retry-"));
  try {
    const f = await fixture(71, directory);
    const hold = vi.spyOn(f.store, "wake").mockImplementation(() => {});
    const request = {
      generation: f.generation,
      all: true,
      requestId: "bulk repair",
    } as const;
    let operationId: string;
    try {
      await f.mark();
      const first = await f.admin.status(handle);
      const pages = [first];
      while (pages.at(-1)!.nextCursor && pages.length < 4) {
        pages.push(
          await f.admin.status(handle, { cursor: pages.at(-1)!.nextCursor }),
        );
      }
      const failures = pages.map((page) => page.generations[0].failures);
      expect(failures.map((items) => items.length)).toEqual([25, 25, 21]);
      expect(failures.flat().map((entry) => entry.workRef)).toEqual(
        f.rows.map((row) => row.workRef),
      );
      expect(JSON.stringify(pages)).not.toContain("private diagnostic");
      expect(pages.at(-1)!.nextCursor).toBeUndefined();
      const [a, b] = await Promise.all([
        f.admin.retry(handle, request),
        f.admin.retry(handle, request),
      ]);
      operationId = a.operationId;
      expect(b.operationId).toBe(operationId);
      expect(await f.counts()).toEqual({ pending: 0, unknown: 71 });
      await expect(
        f.admin.retry(handle, {
          generation: f.generation,
          requestId: request.requestId,
          workRef: f.rows[0].workRef,
        }),
      ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
      await expect(
        f.admin.retry(handle, { ...request, requestId: "another scan" }),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      await sql`create function pg_temp.retry_interrupt() returns trigger language plpgsql as $$ begin
          raise exception 'lost worker'; end $$`.execute(f.db);
      await sql`create trigger retry_interrupt before update of "retryAfter" on reactor."IndexAction"
          for each row execute function pg_temp.retry_interrupt()`.execute(
        f.db,
      );
      await expect(f.advance()).rejects.toThrow("lost worker");
      await sql`drop trigger retry_interrupt on reactor."IndexAction"`.execute(
        f.db,
      );
      expect(await f.counts()).toEqual({ pending: 0, unknown: 71 });
      expect(await f.advance()).toBe(true);
      expect(await f.counts()).toEqual({ pending: 32, unknown: 39 });
      expect((await f.status(operationId)).status).toBe("running");
      f.deny();
      await expect(f.status(operationId)).rejects.toMatchObject({
        code: "INDEX_DENIED",
      });
    } finally {
      hold.mockRestore();
      await f.stop();
    }
    const resumed = await fixture(0, directory);
    try {
      expect(await resumed.status(operationId)).toMatchObject({
        status: "completed",
        generation: f.generation,
      });
      expect(await resumed.admin.retry(handle, request)).toMatchObject({
        operationId,
        status: "completed",
      });
      expect(await resumed.counts()).toEqual({ pending: 0, unknown: 0 });
      const receipts = await resumed.db
        .selectFrom("IndexActionItem")
        .selectAll()
        .where("operationId", "=", operationId)
        .execute();
      expect(receipts).toMatchObject([{ outcome: "completed", revision: "" }]);
      expect(f.rows.map((r) => r.id)).not.toContain(receipts[0].input);
      expect(
        await resumed.db.selectFrom("IndexRetryTicket").selectAll().execute(),
      ).toHaveLength(0);
      const page = await resumed.host.read.queryIndex(handle, {
        consistency: "complete",
        limit: 100,
      });
      expect(new Set(page.results.map((r) => r.documentId))).toEqual(
        new Set(f.ids),
      );
    } finally {
      await resumed.stop();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 90000);

it("retries precisely the original cut, excluding later failures, deterministic failures and work needing view repair", async () => {
  const f = await fixture(41);
  const hold = vi.spyOn(f.store, "wake").mockImplementation(() => {});
  try {
    const { db, generation, admin } = f;
    await f.mark();
    const [late, deterministic, repair, replaced] = f.rows;
    const alter = (id: string) =>
      db.updateTable("IndexInput").where("id", "=", id);
    await alter(late.id).set({ outcome: "empty", failure: null }).execute();
    await alter(deterministic.id)
      .set({ outcome: "failed", failure: "PH-DM-INDEX-INPUT" })
      .execute();
    await alter(repair.id)
      .set({ failure: "PH-DM-INDEX-REBUILD-VIEW" })
      .execute();
    await expect(
      admin.retry(handle, {
        generation,
        requestId: "no repair",
        workRef: repair.workRef,
      }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    const request = { generation, requestId: "snapshot", all: true } as const;
    const { operationId } = await admin.retry(handle, request);
    await alter(late.id).set({ outcome: "unknown" }).execute();
    await alter(replaced.id)
      .set({ revision: "newer", workRef: "newer" })
      .execute();
    let batches = 0;
    while (await f.advance()) expect(++batches).toBeLessThan(10);
    expect(await f.counts()).toEqual({ pending: 37, unknown: 3 });
    expect((await f.status(operationId)).status).toBe("running");
    await f.store.flush();
    expect((await f.status(operationId)).status).toBe("failed");
    expect(await f.counts()).toEqual({ pending: 0, unknown: 3 });
    const items = await db
      .selectFrom("IndexActionItem")
      .selectAll()
      .where("operationId", "=", operationId)
      .execute();
    expect(items.map((i) => i.outcome).sort()).toEqual(["completed", "failed"]);
    const audit = await db.selectFrom("IndexAudit").selectAll().execute();
    const text = JSON.stringify([items, audit, await f.status(operationId)]);
    for (const secret of [
      "private operator",
      "private diagnostic",
      "newer",
      request.requestId,
      ...f.ids,
      ...f.rows.map((r) => r.id),
    ])
      expect(text).not.toContain(secret);
  } finally {
    hold.mockRestore();
    await f.stop();
  }
}, 60000);

it("drops work coordinates on erasure and cancels the remainder when a generation retires", async () => {
  const f = await fixture(39);
  const hold = vi.spyOn(f.store, "wake").mockImplementation(() => {});
  try {
    await f.mark();
    const { host, db, generation, admin } = f;
    const { operationId } = await admin.retry(handle, {
      generation,
      requestId: "erase",
      all: true,
    });
    expect(await f.advance()).toBe(true);
    const input = await db
      .selectFrom("IndexInput")
      .select(["id", "documentId", "revision"])
      .where("generation", "=", generation)
      .where("outcome", "=", "pending")
      .executeTakeFirstOrThrow();
    await (
      await host.write.deleteDocument(input.documentId)
    ).readable;
    const [job] = await host.reactorModule!.documentPurgeService.enqueuePurge(
      [input.documentId],
      "retry-tombstone",
    );
    expect(
      (await host.read.waitForJob(job.id, AbortSignal.timeout(15000))).status,
    ).toBe("READ_READY");
    expect(
      await db
        .selectFrom("IndexActionItem")
        .selectAll()
        .where("input", "=", input.id)
        .execute(),
    ).toEqual([]);
    expect(
      await db
        .selectFrom("IndexRetryTicket")
        .selectAll()
        .where("input", "=", input.id)
        .execute(),
    ).toEqual([]);
    await db
      .updateTable("IndexCatalog")
      .set({ status: "retired" })
      .where("generation", "=", generation)
      .execute();
    let turns = 0;
    while (await advanceRetirement(db, "default"))
      expect(++turns).toBeLessThan(20);
    expect((await f.status(operationId)).status).toBe("failed");
    expect(
      await db
        .selectFrom("IndexRetryTicket")
        .selectAll()
        .where("generation", "=", generation)
        .execute(),
    ).toEqual([]);
    expect(
      await db
        .selectFrom("IndexActionItem")
        .selectAll()
        .where("outcome", "=", "pending")
        .execute(),
    ).toEqual([]);
  } finally {
    hold.mockRestore();
    await f.stop();
  }
}, 60000);

const connectionString = process.env.REACTOR_TEST_PG_URL;
it.runIf(connectionString)(
  "distinguishes PostgreSQL commits from ticket allocation order and claims a page only once",
  async () => {
    const f = await fixture(0);
    const base = new Kysely<Database>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString, max: 4 }),
      }),
    });
    const schema =
      "test_index_retry_" + crypto.randomUUID().replaceAll("-", "");
    try {
      const migration = await runMigrations(base, schema);
      expect(migration.error).toBeUndefined();
      const db = base.withSchema(schema);
      const { generation, plan } = f;
      const catalog = await f.db
        .selectFrom("IndexCatalog")
        .selectAll()
        .where("generation", "=", generation)
        .executeTakeFirstOrThrow();
      await db.insertInto("IndexCatalog").values(catalog).execute();
      const insert = (db: Kysely<Database>, id: string) =>
        db
          .insertInto("IndexInput")
          .values({
            id,
            documentId: id,
            generation,
            alias: "doc",
            branch: "main",
            outcome: "unknown",
          })
          .execute();
      await insert(db, "departing");
      const operationId = "retry-overlap";
      await db.transaction().execute(async (late) => {
        await insert(late, "late");
        await late
          .updateTable("IndexInput")
          .set({ outcome: "published" })
          .where("id", "=", "departing")
          .execute();
        await insert(db, "visible");
        await db.transaction().execute(async (admit) => {
          await lockRetryAdmission(admit, plan.binding);
          await admit
            .insertInto("IndexAction")
            .values({
              generation,
              operationId,
              actor: "test",
              request: "1",
              payload: "1",
              binding: plan.binding,
              action: "retry",
              outcome: "accepted",
            })
            .execute();
          await admitRetry(admit, plan, operationId, {
            generation,
            all: true,
            requestId: "1",
          });
        });
      });
      const tick = () => advanceIndexRetry(db, plan, generation, () => true);
      await db.transaction().execute(async (busy) => {
        await busy
          .selectFrom("IndexInput")
          .select("id")
          .where("id", "=", "visible")
          .forUpdate()
          .execute();
        expect(await tick()).toBe(false);
        expect(
          await db.selectFrom("IndexActionItem").selectAll().execute(),
        ).toEqual([]);
      });
      await Promise.all([tick(), tick()]);
      const rows = await db
        .selectFrom("IndexInput")
        .select(["id", "outcome"])
        .orderBy("id")
        .execute();
      expect(rows).toEqual([
        { id: "departing", outcome: "published" },
        { id: "late", outcome: "unknown" },
        { id: "visible", outcome: "pending" },
      ]);
      const receipts = () =>
        db
          .selectFrom("IndexActionItem")
          .select(["input", "outcome", "revision"])
          .where("operationId", "=", operationId)
          .orderBy("outcome")
          .execute();
      expect(await receipts()).toMatchObject([
        { outcome: "failed", revision: "" },
        { outcome: "pending", input: "visible" },
      ]);
      await db
        .updateTable("IndexInput")
        .set({ outcome: "published" })
        .where("id", "=", "visible")
        .execute();
      expect(await receipts()).toMatchObject([
        { outcome: "completed", revision: "" },
        { outcome: "failed", revision: "" },
      ]);
      await tick();
      expect(
        await db.selectFrom("IndexRetryTicket").select("input").execute(),
      ).toEqual([{ input: "late" }]);
    } finally {
      await base.schema.dropSchema(schema).ifExists().cascade().execute();
      await base.destroy();
      await f.stop();
    }
  },
  60000,
);

it("commits retry admission with its audit and rechecks the actor at release", async () => {
  const f = await fixture(1);
  const hold = vi.spyOn(f.store, "wake").mockImplementation(() => {});
  try {
    const request = {
      generation: f.generation,
      requestId: "sensitive retry",
      all: true,
    } as const;
    await f.mark();
    await sql`create function pg_temp.retry_audit_interrupt() returns trigger language plpgsql as $$ begin
      if NEW.outcome='allowed' then raise exception 'audit unavailable'; end if; return NEW; end $$`.execute(
      f.db,
    );
    await sql`create trigger retry_audit_interrupt before insert on reactor."IndexAudit"
      for each row execute function pg_temp.retry_audit_interrupt()`.execute(
      f.db,
    );
    await expect(f.admin.retry(handle, request)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect(
      await f.db.selectFrom("IndexAction").selectAll().execute(),
    ).toHaveLength(0);
    expect(await f.counts()).toEqual({ pending: 0, unknown: 1 });
    await sql`drop trigger retry_audit_interrupt on reactor."IndexAudit"`.execute(
      f.db,
    );
    let checks = 0;
    const revocable = createIndexAdmin(f.host.documentView, () => ({
      tenant: "default",
      actor: "private operator",
      kind: "operator",
      listedAdmin: true,
      hostSession: false,
      permits: () => ++checks === 1,
    }));
    await expect(revocable.retry(handle, request)).rejects.toMatchObject({
      code: "INDEX_DENIED",
      retryable: false,
      repair: "checkOutcome",
    });
    const receipt = await f.admin.retry(handle, request);
    const [op] = await f.db.selectFrom("IndexAction").selectAll().execute();
    expect(receipt.operationId).toBe(op.operationId);
    const audit = await f.db
      .selectFrom("IndexAudit")
      .select(["action", "outcome", "actor"])
      .where("action", "=", "retryAll")
      .execute();
    expect(
      audit.some((r) => r.outcome === "allowed" && r.actor === op.actor),
    ).toBe(true);
    expect(
      audit.some((r) => r.outcome === "denied" && r.actor === op.actor),
    ).toBe(true);
    expect(
      audit.some((r) => r.outcome === "failed" && r.actor === op.actor),
    ).toBe(true);
  } finally {
    hold.mockRestore();
    await f.stop();
  }
}, 30000);
