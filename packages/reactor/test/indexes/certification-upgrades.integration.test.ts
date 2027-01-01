import { AssignmentV2, multiply } from "./fixture-v2.js";
import { sql } from "kysely";
import { expect, it } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../src/core/reactor-client-builder.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { declareIndexWriter } from "../../src/indexes/writer.js";
import { TestP256Signer } from "../utils/p256-signer.js";
import { Assignment } from "./fixture.js";

it("replays exact reducers through a proved migration and refuses a v2 rename over unmigrated data or an undated boundary", async () => {
  const builder = new ReactorBuilder()
    .withDocumentModelSources([Assignment, AssignmentV2])
    .withUpgradeManifests([
      {
        documentType: "test/assignment",
        latestVersion: 2,
        supportedVersions: [1, 2],
        upgrades: { v2: { toVersion: 2, upgradeReducer: multiply } },
      },
    ]);
  const host = await new ReactorClientBuilder()
    .withSigner((await TestP256Signer.create()).asISigner())
    .withReactorBuilder(builder)
    .buildModule();
  try {
    const store = modelIndexStore(host.documentView)!;
    const db = store.database;
    const add = async (label: string) => {
      const { documentId } = await (
        await host.write.create(Assignment.utils.createDocument())
      ).readable;
      await (
        await host.write.execute(documentId, "main", [
          Assignment.actions.updateTask({ label: "v1", priority: 5 }),
        ])
      ).readable;
      await (
        await host.write.upgradeDocument(documentId, 2)
      ).readable;
      await (
        await host.write.execute(documentId, "main", [
          AssignmentV2.actions.rename({ label }),
        ])
      ).readable;
      return documentId;
    };
    const trusted = await add("approved");
    const mismatched = await add("unconverted");
    const ambiguous = await add("ambiguous");
    await store.flush();
    expect(
      (
        await host.read.queryIndex(Assignment.indexes.byLabel, {
          consistency: "complete",
        })
      ).results,
    ).toEqual([]);
    const active = AssignmentV2.indexes.byLabel;
    expect(
      (
        await host.read.queryIndex(active, { consistency: "complete" })
      ).results.map((hit) => hit.value.priority),
    ).toEqual([500, 500, 500]);
    await db.transaction().execute(async (trx) => {
      await declareIndexWriter(trx, [trusted, mismatched, ambiguous]);
      await trx
        .updateTable("DocumentSnapshot")
        .set({ metadata: null })
        .execute();
      await trx
        .updateTable("DocumentSnapshot")
        .set({ content: { label: "unconverted", priority: 5, notes: null } })
        .where("scope", "=", "global")
        .where("documentId", "=", mismatched)
        .execute();
      for (const table of [
        "Operation",
        "operation_index_operations",
      ] as const) {
        await trx
          .updateTable(table)
          .set({ action: sql`action #- '{input,revision}'` })
          .where("scope", "=", "document")
          .where("index", "=", 2)
          .where("documentId", "=", ambiguous)
          .execute();
      }
    });
    await store.flush();
    const state = (id: string) =>
      db
        .selectFrom("DocumentSnapshot")
        .select(["content", "metadata"])
        .where("documentId", "=", id)
        .where("scope", "=", "global")
        .executeTakeFirstOrThrow();
    expect(await state(trusted)).toMatchObject({
      content: { priority: 500, label: "approved" },
      metadata: { indexSource: { executed: 2, producer: 2, verified: true } },
    });
    expect(await state(mismatched)).toMatchObject({
      content: { priority: 5 },
      metadata: { indexSource: { verified: false, repair: "rebuildView" } },
    });
    expect((await state(ambiguous)).metadata).toBeNull();
    expect((await host.read.queryIndex(active)).results).toMatchObject([
      { documentId: trusted, key: ["approved"], value: { priority: 500 } },
    ]);
    await expect(
      host.read.queryIndex(active, { consistency: "complete" }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  } finally {
    await host.reactorModule!.shutdown();
  }
}, 30_000);
