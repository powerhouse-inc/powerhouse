import { sql } from "kysely";
import { afterEach, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type { InProcessReactorClientModule } from "../../../src/core/types.js";
import {
  installGeneration,
  scanBatch,
} from "../../../src/indexes/generations.js";
import { projectBatch } from "../../../src/indexes/projection.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { rebaseIndexTransactions } from "../../../src/indexes/recovery/transaction-clock.js";
import { declareIndexWriter } from "../../../src/indexes/writer.js";
import { createProtocolGate } from "../../../src/protocol/gate.js";
import { PgDatabase } from "../../purge/e2e/harness.js";
import { Assignment, build } from "../fixture.js";

let host: InProcessReactorClientModule | undefined;
let database: PgDatabase | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  await database?.destroy({ requireDisconnected: true });
  host = undefined;
  database = undefined;
});

async function staged(postgres: boolean, more = 0) {
  const builder = new ReactorBuilder();
  if (postgres) {
    database = await PgDatabase.create(
      "test_index_capture_" + crypto.randomUUID().replaceAll("-", ""),
    );
    builder.withKysely(database.base);
  }
  host = await build(builder);
  const { documentId } = await (
    await host.write.create(Assignment.utils.createDocument())
  ).readable;
  const others: string[] = [];
  for (let i = 0; i < more; i++) {
    const created = await host.write.create(Assignment.utils.createDocument());
    others.push((await created.readable).documentId);
  }
  const store = modelIndexStore(host.documentView)!;
  await store.flush();
  const plan = store.identify(Assignment.indexes.byLabel);
  const { generation } = await store.serving(plan);
  const db = store.database;
  const context = {
    registry: store.registry,
    gate: createProtocolGate({}, store.registry),
  };
  await store.shutdown();
  const receipt = (id = generation) =>
    db
      .selectFrom("IndexInput")
      .selectAll()
      .where("generation", "=", id)
      .where("documentId", "=", documentId)
      .executeTakeFirstOrThrow();
  return { plan, generation, db, context, documentId, others, receipt };
}

for (const postgres of [false, true]) {
  it.runIf(!postgres || process.env.REACTOR_TEST_PG_URL)(
    "captures an edit when the replacement store reuses a transaction ID on " +
      (postgres ? "PostgreSQL" : "PGlite"),
    async () => {
      const { db, plan, generation, context, documentId, receipt } =
        await staged(postgres);
      const before = await receipt();
      expect(before.outcome).toBe("published");
      await db.transaction().execute(async (trx) => {
        await declareIndexWriter(trx, [documentId]);
        // A restored receipt can carry exactly the incoming writer's ID.
        await trx
          .updateTable("IndexInput")
          .set({ lastCapture: sql<string>`pg_current_xact_id()` })
          .where("id", "=", before.id)
          .execute();
        await rebaseIndexTransactions(trx);
        await trx
          .updateTable("DocumentSnapshot")
          .set({
            content: { label: "after handoff", priority: 0, notes: null },
            lastOperationOrdinal: sql<number>`"lastOperationOrdinal"+1`,
          })
          .where("scope", "=", "global")
          .where("documentId", "=", documentId)
          .execute();
      });
      expect((await receipt()).outcome).toBe("pending");
      await projectBatch(db, plan, generation, () => true, context);
      const final = await receipt();
      expect(final.outcome).toBe("published");
      const hit = await db
        .selectFrom("IndexEntry")
        .select("entry")
        .where("input", "=", final.id)
        .executeTakeFirstOrThrow();
      expect(JSON.parse(hit.entry)).toMatchObject({ key: ["after handoff"] });
    },
    60000,
  );
  it.runIf(!postgres || process.env.REACTOR_TEST_PG_URL)(
    "finishes a creation scan while new documents continue arriving on " +
      (postgres ? "PostgreSQL" : "PGlite"),
    async () => {
      const { db, plan, generation, documentId } = await staged(postgres);
      const { ordinal: _, ...operation } = await db
        .selectFrom("operation_index_operations")
        .selectAll()
        .where("documentId", "=", documentId)
        .where("scope", "=", "document")
        .orderBy("ordinal")
        .executeTakeFirstOrThrow();
      const action = operation.action;
      if (!action || typeof action !== "object")
        throw new Error("Expected a creation action");
      const state = await db
        .selectFrom("DocumentSnapshot")
        .selectAll()
        .where("documentId", "=", documentId)
        .where("scope", "=", "global")
        .executeTakeFirstOrThrow();
      const append = (prefix: string, count: number, project: boolean) =>
        db.transaction().execute(async (trx) => {
          const ids = Array.from({ length: count }, (_, n) => prefix + "-" + n);
          await declareIndexWriter(trx, ids);
          await trx
            .insertInto("operation_index_operations")
            .values(
              ids.map((id) => ({
                ...operation,
                opId: id,
                documentId: id,
                action: { ...action, id },
              })),
            )
            .execute();
          if (project)
            await trx
              .insertInto("DocumentSnapshot")
              .values(ids.map((id) => ({ ...state, id, documentId: id })))
              .execute();
        });
      await append("missing", 129, false);
      const shadow = await installGeneration(db, plan, generation);
      const row = () =>
        db
          .selectFrom("IndexCatalog")
          .selectAll()
          .where("generation", "=", shadow.generation)
          .executeTakeFirstOrThrow();
      await scanBatch(db, plan, await row());
      expect((await row()).scanAfter).toBe("");
      await scanBatch(db, plan, await row());
      expect((await row()).creationAfter).toBeGreaterThan(0);
      await append("new", 128, true);
      await scanBatch(db, plan, await row());
      expect((await row()).creationAfter).toBe(-1);
      const all = await db
        .selectFrom("IndexInput")
        .select("documentId")
        .where("generation", "=", shadow.generation)
        .execute();
      expect(all).toHaveLength(258);
    },
    60000,
  );
  it.runIf(!postgres || process.env.REACTOR_TEST_PG_URL)(
    "publishes a bounded model projection despite edits on every attempt on " +
      (postgres ? "PostgreSQL" : "PGlite"),
    async () => {
      const { db, plan, generation, context, documentId, receipt } =
        await staged(postgres);
      const write = async (label: string) =>
        db.transaction().execute(async (trx) => {
          await declareIndexWriter(trx, [documentId]);
          await trx
            .updateTable("DocumentSnapshot")
            .set({
              content: { label, priority: 0, notes: null },
              lastOperationOrdinal: sql<number>`"lastOperationOrdinal"+1`,
            })
            .where("scope", "=", "global")
            .where("documentId", "=", documentId)
            .execute();
        });
      await write("first");
      const initial = await receipt();
      for (let n = 0; n < 4; n++) {
        await projectBatch(
          db,
          plan,
          generation,
          () => true,
          context,
          undefined,
          () => write("edit-" + n),
        );
        if ((await receipt()).outcome === "published") break;
        expect((await receipt()).queuedAt).toEqual(initial.queuedAt);
      }
      const final = await receipt();
      expect(final.outcome).toBe("published");
      const input = await db
        .selectFrom("DocumentSnapshot")
        .select("content")
        .where("documentId", "=", documentId)
        .where("scope", "=", "global")
        .executeTakeFirstOrThrow();
      const hit = await db
        .selectFrom("IndexEntry")
        .select("entry")
        .where("input", "=", final.id)
        .executeTakeFirstOrThrow();
      expect(input.content).toMatchObject({
        label: JSON.parse(hit.entry).key[0],
      });
      await write("again");
      await db
        .updateTable("IndexInput")
        .set({ queuedAt: new Date(0) })
        .where("id", "=", final.id)
        .execute();
      await projectBatch(
        db,
        plan,
        generation,
        () => true,
        context,
        undefined,
        () => write("aged"),
      );
      expect((await receipt()).outcome).toBe("published");
      const aged = await db
        .selectFrom("IndexEntry")
        .select("entry")
        .where("input", "=", final.id)
        .executeTakeFirstOrThrow();
      expect(JSON.parse(aged.entry)).toMatchObject({ key: ["aged"] });
    },
    60000,
  );
  it.runIf(!postgres || process.env.REACTOR_TEST_PG_URL)(
    "prevents a full batch of changing sources from starving later work on " +
      (postgres ? "PostgreSQL" : "PGlite"),
    async () => {
      const { db, plan, generation, context, documentId, others, receipt } =
        await staged(postgres, 32);
      const write = (ids: string[], label: string) =>
        db.transaction().execute(async (trx) => {
          await declareIndexWriter(trx, ids);
          await trx
            .updateTable("DocumentSnapshot")
            .set({
              content: { label, priority: 0, notes: null },
              lastOperationOrdinal: sql<number>`"lastOperationOrdinal"+1`,
            })
            .where("scope", "=", "global")
            .where("documentId", "in", ids)
            .execute();
        });
      await write(others, "scheduled");
      await write([documentId], "last");
      const pending = db
        .selectFrom("IndexInput")
        .select(["id", "revision", "queuedAt", "outcome"])
        .where("generation", "=", generation)
        .where("documentId", "in", others)
        .orderBy("id");
      const original = await pending.execute();
      expect(original).toHaveLength(32);
      expect(original.every((row) => row.outcome === "pending")).toBe(true);
      for (let attempt = 0; attempt < 3; attempt++) {
        let changed = false;
        await projectBatch(
          db,
          plan,
          generation,
          () => true,
          context,
          undefined,
          async () => {
            if (changed) return;
            changed = true;
            await write(others, "concurrent-" + attempt);
          },
        );
      }
      expect((await receipt()).outcome).toBe("published");
      const changed = await pending.execute();
      expect(changed.map((item) => item.queuedAt)).toEqual(
        original.map((item) => item.queuedAt),
      );
      expect(changed.every((row) => row.outcome === "pending")).toBe(true);
      await projectBatch(db, plan, generation, () => true, context);
      expect(
        (await pending.execute()).every((row) => row.outcome === "published"),
      ).toBe(true);
      const latest = await db
        .selectFrom("IndexEntry")
        .select("entry")
        .where("generation", "=", generation)
        .execute();
      expect(latest).toHaveLength(33);
      expect(
        latest.filter((row) => row.entry.includes("concurrent-2")),
      ).toHaveLength(32);
    },
    90000,
  );
  it.runIf(!postgres || process.env.REACTOR_TEST_PG_URL)(
    `compares the final committed projection once on ${postgres ? "PostgreSQL" : "PGlite"}`,
    async () => {
      const { documentId, db, receipt } = await staged(postgres);
      const before = await receipt();
      const write = (...labels: string[]) =>
        db.transaction().execute(async (trx) => {
          await declareIndexWriter(trx, [documentId]);
          for (const label of labels) {
            await trx
              .updateTable("DocumentSnapshot")
              .set({
                content: { label, priority: 0, notes: "unrelated" },
                lastOperationOrdinal: sql<number>`"lastOperationOrdinal"+1`,
                metadata: sql`metadata || '{"irrelevant":1}'::jsonb`,
              })
              .where("documentId", "=", documentId)
              .where("scope", "=", "global")
              .execute();
          }
        });
      await write("intermediate", "new");
      expect(await receipt()).toEqual(before);
      const advances = await db
        .selectFrom("IndexAdvance")
        .select(["before", "through"])
        .where("documentId", "=", documentId)
        .where("scope", "=", "global")
        .where("before", "is not", null)
        .execute();
      expect(advances).toHaveLength(1);
      expect(Number(advances[0].through) - Number(advances[0].before)).toBe(2);
      await write("intermediate", "final");
      const updated = await receipt();
      expect(updated.outcome).toBe("pending");
      expect(updated.revision).not.toBe(before.revision);
      expect(BigInt(updated.changeNumber)).toBe(
        BigInt(before.changeNumber) + 1n,
      );
      await write("new");
      const returned = await receipt();
      expect(returned.queuedAt).toEqual(updated.queuedAt);
      expect(returned.revision).not.toBe(before.revision);
      expect(BigInt(returned.changeNumber)).toBe(
        BigInt(updated.changeNumber) + 1n,
      );
    },
    30000,
  );
}

it.runIf(process.env.REACTOR_TEST_PG_URL)(
  "cannot lock the shadow receipt behind a writer that owns the predecessor comparison",
  async () => {
    const { documentId, plan, generation, db, context, receipt } =
      await staged(true);
    const shadow = await installGeneration(db, plan, generation);
    for (;;) {
      const row = await db
        .selectFrom("IndexCatalog")
        .selectAll()
        .where("generation", "=", shadow.generation)
        .executeTakeFirstOrThrow();
      if (!(await scanBatch(db, plan, row))) break;
    }
    const held = Promise.withResolvers<number>();
    const resume = Promise.withResolvers<void>();
    const writer = db.transaction().execute(async (trx) => {
      await declareIndexWriter(trx, [documentId]);
      await trx
        .updateTable("IndexInput")
        .set({ outcome: "pending" })
        .where("generation", "=", generation)
        .execute();
      held.resolve(
        (
          await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(
            trx,
          )
        ).rows[0].pid,
      );
      await resume.promise;
      await trx
        .updateTable("DocumentSnapshot")
        .set({ content: { label: "latest", priority: 0, notes: null } })
        .where("documentId", "=", documentId)
        .where("scope", "=", "global")
        .execute();
    });
    const pid = await Promise.race([
      held.promise,
      writer.then(() => {
        throw Error("Writer failed to pause");
      }),
    ]);
    const publishing = projectBatch(
      db,
      plan,
      shadow.generation,
      () => true,
      context,
    );
    try {
      await vi.waitFor(async () => {
        const waiting = await sql<{
          waiting: boolean;
        }>`select exists(select from pg_stat_activity
        where datname=current_database() and ${pid} = any(pg_blocking_pids(pid))) as waiting`.execute(
          db,
        );
        expect(waiting.rows[0].waiting).toBe(true);
      });
    } finally {
      resume.resolve();
      const outcomes = await Promise.allSettled([writer, publishing]);
      expect(
        outcomes.map((r) =>
          r.status === "rejected" ? String(r.reason) : r.status,
        ),
      ).toEqual(["fulfilled", "fulfilled"]);
    }
    expect((await receipt(shadow.generation)).outcome).toBe("pending");
    expect(
      await projectBatch(db, plan, shadow.generation, () => true, context),
    ).toBe(1);
    const current = await receipt(shadow.generation);
    const result = await db
      .selectFrom("IndexEntry")
      .select("entry")
      .where("input", "=", current.id)
      .executeTakeFirstOrThrow();
    expect(JSON.parse(result.entry)).toMatchObject({ key: ["latest"] });
  },
  30000,
);
