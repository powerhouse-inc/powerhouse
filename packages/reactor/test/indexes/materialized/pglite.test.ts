import { expect, it } from "vitest";
import type { Database } from "../../../src/core/types.js";
import {
  advanceCandidateRetirements,
  compareCandidateBatch,
} from "../../../src/indexes/materialized/index.js";
import { createTestOperationStore } from "../../factories.js";
import { direct, install, root, target } from "./fixture.js";

it("compares two PGlite generations through staged target publication and bounded retirement", async () => {
  const setup = await createTestOperationStore();
  const db =
    setup.db.withTables<{ [Table in keyof Database]: Database[Table] }>();
  try {
    const first = await install(db, direct, "first");
    const second = await install(db, direct, "second");
    const roots = Array.from({ length: 270 }, (_, i) =>
      root("owner-" + i, "shared"),
    );
    const owner = target("shared", "Acme", 17);
    await first.publish(...roots, owner);
    await second.publish(...roots.toReversed());
    const batch = roots
      .slice(0, 128)
      .map(({ alias, documentId }) => ({ alias, documentId, branch: "main" }));
    const compare = () => compareCandidateBatch(db, "first", "second", batch);
    expect(new Set(await compare())).toEqual(new Set(["different"]));
    await second.publish(owner);
    expect(new Set(await compare())).toEqual(new Set(["pending"]));
    await second.drain();
    expect(new Set(await compare())).toEqual(new Set(["equal"]));
    await db
      .updateTable("IndexCatalog")
      .set({ status: "retired" })
      .where("generation", "=", "first")
      .execute();
    let pages = 0;
    while (await advanceCandidateRetirements(db, "first")) {
      if (++pages > 4) throw new Error("Retirement did not converge");
    }
    expect(pages).toBe(4);
    const records = await db
      .selectFrom("IndexCandidateInput")
      .select(["generation", "documentId"])
      .execute();
    expect(records).toHaveLength(271);
    expect(records.every((record) => record.generation === "second")).toBe(
      true,
    );
    expect(await second.query([roots[0], owner])).toEqual([["owner-0", 17]]);
    expect(await second.query([roots[0]])).toEqual([["owner-0", null]]);
  } finally {
    await setup.db.destroy();
    await setup.cleanup();
  }
});
