import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  creationActions,
  withSignaturePolicy,
} from "@powerhousedao/shared/document-model";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { expect, it } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { Database } from "../../src/core/types.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { declareIndexWriter } from "../../src/indexes/writer.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../../src/storage/migrations/migrator.js";
import { Assignment, build } from "./fixture.js";

function open(directory: string) {
  const pg = new PGlite(directory);
  const db = new Kysely<Database>({ dialect: new PGliteDialect(pg) });
  return { db, pg };
}

async function createLegacyStore(directory: string) {
  const { db, pg } = open(directory);
  const host = await build(new ReactorBuilder().withKysely(db));
  const ids: string[] = [];
  try {
    for (const [label, priority] of [
      ["first", 7],
      ["second", 19],
    ] as const) {
      const { documentId } = await (
        await host.write.create(Assignment.utils.createDocument())
      ).readable;
      ids.push(documentId);
      await (
        await host.write.execute(documentId, "main", [
          Assignment.actions.updateTask({ label, priority }),
        ])
      ).readable;
    }
    const saved = await host.read.get(ids[0]);
    await host
      .reactorModule!.database.insertInto("Keyframe")
      .values({
        scope: "global",
        revision: 0,
        branch: "main",
        documentId: ids[0],
        documentType: saved.header.documentType,
        document: {
          ...saved,
          state: { ...saved.state, global: { label: "wrong", priority: 0 } },
        },
      })
      .execute();
  } finally {
    await host.reactorModule!.shutdown();
    if (!pg.closed) await pg.close();
  }
  const legacy = open(directory);
  try {
    const downgraded = await runMigrations(
      legacy.db,
      REACTOR_SCHEMA,
      "032_create_migration_release",
    );
    expect(downgraded.error).toBeUndefined();
    const old = legacy.db.withSchema(REACTOR_SCHEMA);
    await old.updateTable("DocumentSnapshot").set({ metadata: null }).execute();
    await old
      .updateTable("DocumentSnapshot")
      .set({ metadata: { custom: "kept" } })
      .where("scope", "=", "global")
      .where("documentId", "=", ids[1])
      .execute();
  } finally {
    await legacy.db.destroy();
    if (!legacy.pg.closed) await legacy.pg.close();
  }
  return ids;
}

it("certifies signed pre-index snapshots on disk, ignores cached keyframes and preserves proof through a partial edit and restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "index-legacy-"));
  try {
    const ids = await createLegacyStore(directory);
    for (const phase of ["upgrade", "restart"]) {
      const { db, pg } = open(directory);
      const host = await build(new ReactorBuilder().withKysely(db));
      try {
        const store = modelIndexStore(host.documentView)!;
        const expected = [
          { documentId: ids[0], key: ["first"], value: { priority: 7 } },
          { documentId: ids[1], key: ["second"], value: { priority: 19 } },
        ];
        const complete = async () => {
          await store.flush();
          const state = await store.database
            .selectFrom("DocumentSnapshot")
            .select(["content", "metadata"])
            .where("scope", "=", "global")
            .where("documentId", "=", ids[0])
            .executeTakeFirstOrThrow();
          expect(state).toMatchObject({
            content: { label: "first", priority: 7 },
            metadata: { indexSource: { verified: true } },
          });
          return (
            await host.read.queryIndex(Assignment.indexes.byLabel, {
              consistency: "complete",
            })
          ).results;
        };
        expect(await complete()).toMatchObject(expected);
        if (phase === "upgrade") {
          await (
            await host.write.execute(ids[1], "main", [
              Assignment.actions.setNotes({ notes: "signed edit" }),
            ])
          ).readable;
          expect(await complete()).toMatchObject(expected);
        }
        const row = await store.database
          .selectFrom("DocumentSnapshot")
          .select(["content", "metadata"])
          .where("documentId", "=", ids[1])
          .where("scope", "=", "global")
          .executeTakeFirstOrThrow();
        expect(row).toMatchObject({
          metadata: {
            custom: "kept",
            indexSource: { executed: 1, producer: 1, verified: true },
          },
          content: { notes: "signed edit", priority: 19 },
        });
      } finally {
        await host.reactorModule!.shutdown();
        if (!pg.closed) await pg.close();
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 45_000);

it("proves an empty creation from complete history, then publishes the first seed and refuses a lost snapshot", async () => {
  const host = await build();
  try {
    const store = modelIndexStore(host.documentView)!;
    const db = store.database;
    const document = withSignaturePolicy(
      Assignment.utils.createDocument(),
      "legacy",
    );
    const id = document.header.id;
    const [create, seed] = creationActions(document, { "base-reducer": 2 });
    await (
      await host.write.execute(id, "main", [create])
    ).readable;
    await store.flush();
    await db
      .updateTable("DocumentSnapshot")
      .set({ metadata: null })
      .where("documentId", "=", id)
      .execute();
    const complete = async () => {
      await store.flush();
      return (
        await host.read.queryIndex(Assignment.indexes.byLabel, {
          consistency: "complete",
        })
      ).results;
    };
    expect(await complete()).toEqual([]);
    const creation = () =>
      db
        .selectFrom("DocumentSnapshot")
        .select("metadata")
        .where("documentId", "=", id)
        .where("scope", "=", "document")
        .executeTakeFirstOrThrow();
    expect((await creation()).metadata).toMatchObject({
      indexSource: {
        created: true,
        verified: true,
        unseededScopes: ["global"],
      },
    });
    await (
      await host.write.execute(id, "main", [seed])
    ).readable;
    expect(await complete()).toMatchObject([{ documentId: id, key: ["new"] }]);
    await db
      .deleteFrom("DocumentSnapshot")
      .where("scope", "=", "global")
      .where("documentId", "=", id)
      .execute();
    await expect(complete()).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect((await creation()).metadata).toMatchObject({
      indexSource: { repair: "rebuildView" },
    });
    await (
      await host.write.deleteDocument(id)
    ).readable;
    expect(await complete()).toEqual([]);
  } finally {
    await host.reactorModule!.shutdown();
  }
}, 30_000);

it("keeps disagreement, partial replication and mismatched denial evidence unavailable without altering observed data", async () => {
  const host = await build();
  try {
    const store = modelIndexStore(host.documentView)!;
    const db = store.database;
    const add = async (label: string) => {
      const { documentId } = await (
        await host.write.create(Assignment.utils.createDocument())
      ).readable;
      await (
        await host.write.execute(documentId, "main", [
          Assignment.actions.updateTask({ label, priority: 7 }),
        ])
      ).readable;
      return documentId;
    };
    const mismatch = await add("expected");
    const partial = await add("partial");
    const denial = await add("denial");
    const healthy = await add("healthy");
    await store.flush();
    await db.transaction().execute(async (trx) => {
      await declareIndexWriter(trx, [mismatch, partial, denial, healthy]);
      await trx
        .updateTable("DocumentSnapshot")
        .set({ metadata: null })
        .execute();
      await trx
        .updateTable("DocumentSnapshot")
        .set({ content: { label: "view only", priority: 7, notes: null } })
        .where("scope", "=", "global")
        .where("documentId", "=", mismatch)
        .execute();
      await trx
        .deleteFrom("Operation")
        .where("documentId", "=", partial)
        .where("scope", "=", "document")
        .where("index", "=", 1)
        .execute();
      await trx
        .updateTable("operation_index_operations")
        .set({ deniedReason: "denied by grant" })
        .where("documentId", "=", denial)
        .where("scope", "=", "global")
        .execute();
    });
    await store.flush();
    const row = (id: string) =>
      db
        .selectFrom("DocumentSnapshot")
        .select(["metadata", "content"])
        .where("documentId", "=", id)
        .where("scope", "=", "global")
        .executeTakeFirstOrThrow();
    expect(await row(mismatch)).toMatchObject({
      content: { label: "view only", priority: 7 },
      metadata: { indexSource: { verified: false, repair: "rebuildView" } },
    });
    expect((await row(partial)).metadata).toBeNull();
    expect((await row(denial)).metadata).toBeNull();
    expect((await row(healthy)).metadata).toMatchObject({
      indexSource: { verified: true },
    });
    await expect(
      host.read.queryIndex(Assignment.indexes.byLabel, {
        consistency: "complete",
      }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(
      (await host.read.queryIndex(Assignment.indexes.byLabel)).results,
    ).toMatchObject([{ documentId: healthy, key: ["healthy"] }]);
    await db.transaction().execute(async (trx) => {
      await declareIndexWriter(trx, [mismatch]);
      await trx
        .updateTable("DocumentSnapshot")
        .set({ content: { label: "expected", priority: 7, notes: null } })
        .where("scope", "=", "global")
        .where("documentId", "=", mismatch)
        .execute();
    });
    await store.flush();
    expect((await row(mismatch)).metadata).toEqual({
      indexSource: { verified: true, executed: 1, producer: 1 },
    });
    expect(
      (await host.read.queryIndex(Assignment.indexes.byLabel)).results,
    ).toMatchObject([
      { documentId: mismatch, key: ["expected"] },
      { documentId: healthy, key: ["healthy"] },
    ]);
  } finally {
    await host.reactorModule!.shutdown();
  }
}, 30_000);
