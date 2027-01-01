import { expect, it } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { compareGenerationBatch } from "../../../src/indexes/comparison.js";
import {
  activate,
  installGeneration,
  scanBatch,
} from "../../../src/indexes/generations.js";
import { advanceIndexCandidates } from "../../../src/indexes/materialized/index.js";
import { projectBatch } from "../../../src/indexes/projection.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { createProtocolGate } from "../../../src/protocol/gate.js";
import { Assignment, build } from "../fixture.js";
import { alternate } from "./fixture.js";

it.for(["serving", "shadow", "orphaned", "negative"])(
  "reconstructs a damaged %s watch without invalidating the healthy copy",
  { timeout: 30000 },
  async (which, { onTestFinished }) => {
    const host = await build(
      new ReactorBuilder().withModelIndexes({
        packageName: "@test/replacement",
        indexes: { byCode: alternate },
      }),
    );
    onTestFinished(() => host.reactorModule!.shutdown());
    const { documentId } = await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
    const store = modelIndexStore(host.documentView)!;
    await store.flush();
    const db = store.database;
    const plan = store.identify(alternate);
    const previous = (await store.serving(plan)).generation;
    const context = {
      registry: store.registry,
      gate: createProtocolGate({}, store.registry),
    };
    await store.shutdown();
    const { generation } = await installGeneration(db, plan, previous);
    const row = () =>
      db
        .selectFrom("IndexCatalog")
        .selectAll()
        .where("generation", "=", generation)
        .executeTakeFirstOrThrow();
    const source = (g: string) =>
      db
        .selectFrom("IndexInput")
        .selectAll()
        .where("generation", "=", g)
        .where("documentId", "=", documentId)
        .where("alias", "=", "r")
        .executeTakeFirstOrThrow();
    const compare = async () => {
      for (let i = 0; i < 24; i++) {
        if (!(await compareGenerationBatch(db, plan, await row(), () => true)))
          return;
      }
      throw new Error("Candidate comparison did not settle");
    };
    const publish = async (g: string) => {
      for (let i = 0; i < 24; i++) {
        if (
          !(await projectBatch(db, plan, g, () => true, context)) &&
          !(await advanceIndexCandidates(db, plan, g, () => true))
        )
          return;
      }
      throw new Error("Candidate publication did not settle");
    };
    for (let i = 0; await scanBatch(db, plan, await row()); i++)
      if (i > 24) throw new Error("Source scan did not settle");
    await publish(generation);
    const damaged = which === "serving" ? previous : generation;
    const healthy = which === "serving" ? generation : previous;
    const before = await source(healthy);
    const input = await source(damaged);
    const watch = (id: string) =>
      db
        .selectFrom("IndexCandidateWatch")
        .selectAll()
        .where("input", "=", id)
        .executeTakeFirstOrThrow();
    const original = await watch(input.id);
    expect(original.positive).toBe(true);
    await db
      .updateTable("IndexCandidateWatch")
      .set(
        which === "orphaned"
          ? { observed: "-1" }
          : which === "negative"
            ? { positive: false }
            : { member: "damaged" },
      )
      .where("input", "=", input.id)
      .execute();
    await compare();
    expect(await source(healthy)).toEqual(before);
    expect((await source(damaged)).outcome).toEqual("pending");
    if (which !== "serving") {
      expect(await activate(db, plan, generation)).toBe(false);
      await publish(damaged);
      await compare();
      expect((await watch(input.id)).member).toEqual(original.member);
    }
    expect(await activate(db, plan, generation)).toBe(true);
    expect(await watch((await source(generation)).id)).toMatchObject({
      member: original.member,
      positive: true,
    });
  },
);
