import { declareIndexWriter } from "../../../src/indexes/writer.js";
import { afterEach, expect, it } from "vitest";
import type { InProcessReactorClientModule } from "../../../src/core/types.js";
import { compareGenerationBatch } from "../../../src/indexes/comparison.js";
import {
  activate,
  installGeneration,
  scanBatch,
} from "../../../src/indexes/generations.js";
import { projectBatch } from "../../../src/indexes/projection.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { createProtocolGate } from "../../../src/protocol/gate.js";
import { Assignment, build } from "../fixture.js";

let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule!.shutdown();
  host = undefined;
});

async function staged() {
  host = await build();
  const { documentId } = await (
    await host.write.create(Assignment.utils.createDocument())
  ).readable;
  await (
    await host.write.execute(documentId, "main", [
      Assignment.actions.updateTask({ label: "Release", priority: 7 }),
    ])
  ).readable;
  const store = modelIndexStore(host.documentView)!;
  await store.flush();
  const plan = store.identify(Assignment.indexes.byLabel);
  const previous = (await store.serving(plan)).generation;
  const db = store.database;
  const context = {
    registry: store.registry,
    gate: createProtocolGate({}, store.registry),
  };
  // Drive each durable boundary explicitly. Only the automatic scheduler stops.
  await store.shutdown();
  const { generation } = await installGeneration(db, plan, previous);
  const row = () =>
    db
      .selectFrom("IndexCatalog")
      .selectAll()
      .where("generation", "=", generation)
      .executeTakeFirstOrThrow();
  while (await scanBatch(db, plan, await row())) {
    /* page until captured */
  }
  const active = () =>
    db
      .selectFrom("IndexCatalog")
      .select("generation")
      .where("binding", "=", plan.binding)
      .where("status", "=", "active")
      .executeTakeFirstOrThrow()
      .then((r) => r.generation);
  const compare = async () => {
    for (let i = 0; i < 12; i++) {
      if (!(await compareGenerationBatch(db, plan, await row(), () => true)))
        return;
    }
    throw new Error("Comparison failed to settle");
  };
  const source = (g: string) =>
    db
      .selectFrom("IndexInput")
      .selectAll()
      .where("generation", "=", g)
      .where("documentId", "=", documentId)
      .executeTakeFirstOrThrow();
  const publish = (g: string) => projectBatch(db, plan, g, () => true, context);
  const swap = () => activate(db, plan, generation);
  const debt = () =>
    db
      .selectFrom("IndexComparison")
      .selectAll()
      .where("generation", "=", generation)
      .execute();
  const binding = plan.binding;
  return {
    db,
    source,
    compare,
    active,
    publish,
    swap,
    previous,
    generation,
    debt,
    documentId,
    binding,
  };
}

it("holds back a pending replacement, then rechecks a late old publication at the final fence", async () => {
  const { db, previous, generation, compare, publish, swap, active, debt } =
    await staged();
  await compare();
  expect(await swap()).toBe(false);
  expect(await active()).toBe(previous);
  await publish(generation);
  await compare();
  expect(await debt()).toHaveLength(0);
  await db
    .updateTable("IndexInput")
    .set({ outcome: "pending" })
    .where("generation", "=", previous)
    .execute();
  await compare();
  expect(await debt()).toHaveLength(0);
  await publish(previous);
  expect(await debt()).toHaveLength(1);
  expect(await swap()).toBe(false);
  await compare();
  expect(await swap()).toBe(true);
  expect(await active()).toBe(generation);
  expect(await publish(previous)).toBe(0);
}, 30000);

it.each(["old", "new"])(
  "reconstructs the %s copy independently after an output disagreement",
  async (which) => {
    const {
      db,
      previous,
      generation,
      publish,
      compare,
      source,
      swap,
      active,
      debt,
    } = await staged();
    await publish(generation);
    await compare();
    const damaged = which === "old" ? previous : generation;
    const healthy = which === "old" ? generation : previous;
    const before = await source(healthy);
    await db
      .updateTable("IndexEntry")
      .set({ entry: "{}" })
      .where("generation", "=", damaged)
      .execute();
    expect(await debt()).toHaveLength(1);
    expect(await swap()).toBe(false);
    await compare();
    expect(await active()).toBe(previous);
    expect((await source(damaged)).outcome).toBe("pending");
    expect(await source(healthy)).toEqual(before);
    if (which === "new") {
      expect(await swap()).toBe(false);
      await publish(damaged);
      await compare();
    }
    // An independently verified replacement may take over from a withdrawn,
    // damaged old row without waiting for the old worker to rebuild it.
    expect(await swap()).toBe(true);
    const entry = await db
      .selectFrom("IndexEntry")
      .select("entry")
      .where("generation", "=", generation)
      .executeTakeFirstOrThrow();
    expect(JSON.parse(entry.entry)).toMatchObject({
      key: ["Release"],
      value: { priority: 7 },
    });
  },
  30000,
);

it("preserves the same document-level failure without globally blocking publication", async () => {
  const { db, previous, generation, compare, swap, source } = await staged();
  await db
    .deleteFrom("IndexEntry")
    .where("generation", "in", [previous, generation])
    .execute();
  await db
    .updateTable("IndexInput")
    .set({
      outcome: "failed",
      failure: "PH-DM-INDEX-INPUT",
      documentType: "test/assignment",
      version: 1,
    })
    .where("generation", "in", [previous, generation])
    .execute();
  await compare();
  expect(await swap()).toBe(true);
  expect(await source(generation)).toMatchObject({
    outcome: "failed",
    failure: "PH-DM-INDEX-INPUT",
  });
}, 30000);

it("keeps work pending in both generations available to complete reads", async () => {
  const { db, previous, generation, compare, swap, source, publish } =
    await staged();
  await db
    .updateTable("IndexInput")
    .set({ outcome: "pending" })
    .where("generation", "=", previous)
    .execute();
  await compare();
  expect(await swap()).toBe(true);
  expect((await source(generation)).outcome).toBe("pending");
  await publish(generation);
  expect((await source(generation)).outcome).toBe("published");
}, 30000);

it("repairs an absent row by inventory identity even without a new source event", async () => {
  const { db, generation, compare, swap, publish, source } = await staged();
  await db
    .deleteFrom("IndexInput")
    .where("generation", "=", generation)
    .execute();
  await compare();
  expect(await swap()).toBe(false);
  expect((await source(generation)).outcome).toBe("pending");
  await publish(generation);
  await compare();
  expect(await swap()).toBe(true);
}, 30000);

it("closes a bounded tail of paired captures atomically even if a write lands after every comparison", async () => {
  const {
    db,
    previous,
    generation,
    compare,
    swap,
    publish,
    source,
    documentId,
  } = await staged();
  await publish(generation);
  await compare();
  await db.transaction().execute(async (trx) => {
    await declareIndexWriter(trx, [documentId]);
    await trx
      .updateTable("DocumentSnapshot")
      .set({ content: { label: "fresh", priority: 8, notes: null } })
      .where("documentId", "=", documentId)
      .where("scope", "=", "global")
      .execute();
  });
  expect((await source(previous)).outcome).toBe("pending");
  expect((await source(generation)).outcome).toBe("pending");
  expect(await swap()).toBe(true);
  await publish(generation);
  const input = await source(generation);
  const entry = await db
    .selectFrom("IndexEntry")
    .select("entry")
    .where("input", "=", input.id)
    .executeTakeFirstOrThrow();
  expect(JSON.parse(entry.entry)).toMatchObject({ documentId, key: ["fresh"] });
}, 30000);

it("does not close a partial or unverified tail under the final lock", async () => {
  const { db, previous, generation, compare, swap, publish, active } =
    await staged();
  await publish(generation);
  await compare();
  await db
    .updateTable("IndexInput")
    .set({ outcome: "pending", lastCapture: null })
    .where("generation", "in", [previous, generation])
    .execute();
  expect(await swap()).toBe(false);
  expect(await active()).toBe(previous);
}, 30000);
