import { defineIndex } from "document-model";
import { expect, it } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { bindModelIndexes } from "../../../src/indexes/client.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { Assignment, build } from "../fixture.js";

const joined = (execution: "materialized" | "query") =>
  defineIndex({
    name: execution,
    execution,
    sources: { r: Assignment, t: Assignment },
    query: ({ db }) =>
      db
        .selectFrom("r")
        .leftJoin("t", "r.label", "t.label")
        .select(["r.label", "t.priority as matched"]),
    key: ["label"],
    limits: { maxRows: 3, maxCombinations: 1 },
  });
const indexes = {
  query: joined("query"),
  materialized: joined("materialized"),
};

it(
  "counts only authorized combinations and failures for a sparse left join",
  { timeout: 30000 },
  async ({ onTestFinished }) => {
    const host = await build(
      new ReactorBuilder()
        .withExecutorConfig({ maxConcurrency: 4 })
        .withModelIndexes({
          packageName: "@test/sparse",
          indexes,
        }),
    );
    onTestFinished(() => host.reactorModule!.shutdown());
    const store = modelIndexStore(host.documentView)!;
    const create = async () =>
      (
        await (
          await host.write.create(Assignment.utils.createDocument())
        ).readable
      ).documentId;
    const root = await create();
    const allowed = new Set<string>();
    const reader = bindModelIndexes(host.read, {
      subject: {},
      binding: "sparse",
      admit: () => true,
      audience: () => false,
      authorize(id, _branch, dep) {
        return dep.alias === "r" ? id === root : allowed.has(id);
      },
    });
    const check = async (matched: number | null) => {
      for (const index of Object.values(indexes)) {
        const page = await reader.queryIndex(index, { limit: 1 });
        expect(page.results).toEqual([
          {
            documentId: root,
            branch: "main",
            key: ["new"],
            value: { matched },
          },
        ]);
        expect(page.coverage).toBe("complete");
        expect(page.partial).toBe(false);
        expect(page.nextCursor).toBeUndefined();
      }
    };
    const checkFailure = async (code: string) => {
      for (const index of Object.values(indexes))
        await expect(
          reader.queryIndex(index, { limit: 1 }),
        ).rejects.toMatchObject({ code });
    };
    await store.flush();
    await check(null);
    const ids: string[] = [];
    for (let i = 0; i < 64; i += 4)
      ids.push(...(await Promise.all(Array.from({ length: 4 }, create))));
    await store.flush();
    await check(null);
    allowed.add(ids[0]);
    await check(0);
    allowed.add(ids[1]);
    await checkFailure("INDEX_LIMIT");
    allowed.clear();
    await store.database
      .updateTable("IndexInput")
      .set({ outcome: "failed", failure: "PH-DM-INDEX-INPUT" })
      .where("documentId", "=", ids[1])
      .where("alias", "=", "t")
      .execute();
    await check(null);
    allowed.add(ids[1]);
    await checkFailure("INDEX_INCOMPLETE");
    allowed.clear();
    await check(null);
  },
);
