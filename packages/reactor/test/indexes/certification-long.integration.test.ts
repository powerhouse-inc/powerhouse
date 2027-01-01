import { withSignaturePolicy } from "@powerhousedao/shared/document-model";
import { sql } from "kysely";
import { expect, it } from "vitest";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { Assignment, build } from "./fixture.js";

it("certifies long signed histories and rejects a late disagreement even when the final state is unchanged", async () => {
  const host = await build();
  try {
    const store = modelIndexStore(host.documentView)!;
    const db = store.database;
    const { documentId } = await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
    const submit = async (notes: string[]) => {
      const result = await (
        await host.write.execute(
          documentId,
          "main",
          notes.map((value) => Assignment.actions.setNotes({ notes: value })),
        )
      ).readable;
      expect(result.job.result?.allApplied).toBe(true);
    };
    await (
      await host.write.execute(documentId, "main", [
        Assignment.actions.updateTask({ label: "first", priority: 7 }),
      ])
    ).readable;
    const text = "a".repeat(4096);
    for (let batch = 0; batch < 7; batch++) {
      await submit(
        Array.from({ length: 300 }, (_, i) => `${batch * 300 + i}-${text}`),
      );
    }
    await submit(["current"]);
    await store.flush();
    const history = await db
      .selectFrom("Operation")
      .where("documentId", "=", documentId)
      .select([
        sql<number>`count(*)`.as("count"),
        sql<number>`sum(octet_length(action::text))`.as("bytes"),
      ])
      .executeTakeFirstOrThrow();
    expect(Number(history.count)).toBe(2104);
    expect(Number(history.bytes)).toBeGreaterThan(8 * 1024 * 1024);
    const current = () =>
      db
        .selectFrom("DocumentSnapshot")
        .select(["metadata", "content"])
        .where("documentId", "=", documentId)
        .where("scope", "=", "global")
        .executeTakeFirstOrThrow();
    const query = async () => {
      await store.flush();
      return host.read.queryIndex(Assignment.indexes.byLabel, {
        consistency: "complete",
      });
    };
    async function forget(deniedReason: string | null) {
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("DocumentSnapshot")
          .set({ metadata: null })
          .where("documentId", "=", documentId)
          .execute();
        await trx
          .updateTable("operation_index_operations")
          .set({ deniedReason })
          .where("documentId", "=", documentId)
          .where("scope", "=", "global")
          .where("index", "=", 2049)
          .execute();
      });
    }
    const row = { documentId, key: ["first"], value: { priority: 7 } };
    await forget(null);
    await expect(query()).resolves.toMatchObject({
      coverage: "complete",
      results: [row],
    });
    expect(await current()).toMatchObject({
      metadata: { indexSource: { executed: 1, producer: 1, verified: true } },
    });
    await submit(["partial"]);
    await expect(query()).resolves.toMatchObject({
      coverage: "complete",
      results: [row],
    });
    expect(await current()).toMatchObject({
      content: { label: "first", priority: 7, notes: "partial" },
    });
    await forget("not accepted");
    await expect(query()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(await current()).toMatchObject({
      metadata: null,
      content: { label: "first", priority: 7, notes: "partial" },
    });
  } finally {
    await host.reactorModule!.shutdown();
  }
}, 120_000);

it.each([1, 2, 3])(
  "recovers a base-reducer %i undo targeting the preceding replay page",
  async (version) => {
    const host = await build();
    try {
      const store = modelIndexStore(host.documentView)!;
      const doc = withSignaturePolicy(
        Assignment.utils.createDocument(),
        "legacy",
        { protocolVersions: { "base-reducer": version } },
      );
      const { documentId } = await (await host.write.create(doc)).readable;
      const updates = Array.from({ length: 128 }, (_, i) =>
        Assignment.actions.updateTask({ label: "row " + i, priority: i }),
      );
      await (
        await host.write.execute(documentId, "main", updates)
      ).readable;
      const verify = async (priority: number) => {
        await store.flush();
        await store.database
          .updateTable("DocumentSnapshot")
          .set({ metadata: null })
          .where("documentId", "=", documentId)
          .execute();
        await store.flush();
        const page = await host.read.queryIndex(Assignment.indexes.byLabel, {
          consistency: "complete",
        });
        expect(page.results).toMatchObject([
          { documentId, key: ["row " + priority], value: { priority } },
        ]);
      };
      await (
        await host.write.undo(documentId)
      ).readable;
      await verify(126);
      if (version === 1) return;
      await (
        await host.write.undo(documentId)
      ).readable;
      await verify(125);
      if (version === 3) {
        await (
          await host.write.redo(documentId)
        ).readable;
        await verify(126);
      }
    } finally {
      await host.reactorModule!.shutdown();
    }
  },
  45000,
);
