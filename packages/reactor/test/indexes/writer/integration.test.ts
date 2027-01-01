import { afterEach, expect, it } from "vitest";
import { sql } from "kysely";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type { InProcessReactorClientModule } from "../../../src/core/types.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import {
  checkIndexProtocol,
  declareIndexWriter,
} from "../../../src/indexes/writer.js";
import { Assignment, build } from "../fixture.js";

let host: InProcessReactorClientModule | undefined;
const { byLabel } = Assignment.indexes;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});

async function prepare(allowed = () => true) {
  host = await build(
    new ReactorBuilder().withIndexPolicy({
      tenant: "test",
      revision: "1",
      canRead: allowed,
    }),
  );
  const store = modelIndexStore(host.documentView)!;
  const plan = store.identify(byLabel);
  const { documentId } = await (
    await host.write.create(Assignment.utils.createDocument())
  ).readable;
  await store.flush();
  const { generation } = await store.serving(plan);
  return {
    owner: host,
    store,
    plan,
    generation,
    documentId,
    db: store.database,
  };
}

it("enforces the storage protocol even on a connection that has previously admitted a correct transaction", async () => {
  const { db, owner, documentId, store } = await prepare();
  const write = db
    .updateTable("DocumentSnapshot")
    .set({ content: { priority: 42, label: "stale", notes: null } })
    .where("documentId", "=", documentId)
    .where("scope", "=", "global");
  await expect(write.execute()).rejects.toThrow(
    "Unsupported index writer protocol",
  );
  await (
    await owner.write.execute(documentId, "main", [
      Assignment.actions.updateTask({ label: "signed", priority: 5 }),
    ])
  ).readable;
  await expect(write.execute()).rejects.toThrow(
    "Unsupported index writer protocol",
  );
  await store.flush();
  expect((await owner.read.queryIndex(byLabel)).results[0]).toMatchObject({
    key: ["signed"],
    value: { priority: 5 },
  });
  await db.updateTable("IndexWriterProtocol").set({ minimum: 2 }).execute();
  await expect(checkIndexProtocol(db)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(owner.read.queryIndex(byLabel)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(
    db.transaction().execute(async (trx) => {
      await declareIndexWriter(trx);
      await trx
        .updateTable("DocumentSnapshot")
        .set({ isDeleted: true })
        .where("documentId", "=", documentId)
        .execute();
    }),
  ).rejects.toThrow("Unsupported index writer protocol");
}, 30000);

it("uses accepted creation evidence when a partial view has lost every source snapshot before installation", async () => {
  let allowed = true;
  const { owner, db, documentId, store } = await prepare(() => allowed);
  const type = Assignment.documentModel.global.id;
  const module = store.registry.getModule(type, 1);
  store.registry.unregisterModules(type);
  await store.flush();
  await db
    .deleteFrom("DocumentSnapshot")
    .where("documentId", "=", documentId)
    .execute();
  store.registry.registerModules(module);
  await store.flush();
  const { generation } = await store.serving(store.identify(byLabel));
  const input = await db
    .selectFrom("IndexInput")
    .select(["outcome", "failure"])
    .where("generation", "=", generation)
    .executeTakeFirst();
  expect(input).toEqual({ outcome: "unknown", failure: "PH-DM-INDEX-SOURCE" });
  await expect(
    owner.read.queryIndex(byLabel, { consistency: "complete" }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  allowed = false;
  await expect(
    owner.read.queryIndex(byLabel, { consistency: "complete" }),
  ).resolves.toMatchObject({ results: [], partial: false });
}, 30000);

it("finds missing inputs and stale output in a resumable inventory pass", async () => {
  const { owner, db, documentId, store, generation } = await prepare();
  const second = await (
    await owner.write.create(Assignment.utils.createDocument())
  ).readable;
  await store.flush();
  await db
    .updateTable("IndexEntry")
    .set({ entry: "{}" })
    .where("generation", "=", generation)
    .execute();
  await db
    .deleteFrom("IndexInput")
    .where("generation", "=", generation)
    .where("documentId", "=", documentId)
    .execute();
  await db
    .updateTable("IndexCatalog")
    .set({ inspectAt: new Date(0) })
    .where("generation", "=", generation)
    .execute();
  await store.flush();
  const query = await owner.read.queryIndex(byLabel, {
    consistency: "complete",
  });
  expect(query.results.map((r) => r.documentId).sort()).toEqual(
    [documentId, second.documentId].sort(),
  );
  expect(query.results.map((r) => r.key)).toEqual([["new"], ["new"]]);
  expect(
    await db
      .selectFrom("IndexCatalog")
      .select(["sourceAfter", "inputAfter", "inspectAfter"])
      .where("generation", "=", generation)
      .executeTakeFirst(),
  ).toEqual({ sourceAfter: null, inputAfter: null, inspectAfter: null });
}, 30000);

it("withdraws generations after a view reset and never answers absence from the truncated source", async () => {
  const { db, owner, store, generation } = await prepare();
  await sql`truncate table reactor."DocumentSnapshot"`.execute(db);
  await expect(owner.read.queryIndex(byLabel)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await store.flush();
  expect((await store.serving(store.identify(byLabel))).generation).not.toBe(
    generation,
  );
  await expect(
    owner.read.queryIndex(byLabel, { consistency: "complete" }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
}, 30000);

it("does not silently discard an explicit malformed consistency token", async () => {
  const { owner } = await prepare();
  for (const value of [null, false, "", 0, []]) {
    await expect(
      owner.read.queryIndex(byLabel, { consistencyToken: value as never }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
  }
}, 30000);
