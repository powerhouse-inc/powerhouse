import { advanceRetryRetirement } from "./admin-retry.js";
import { sql, type Kysely } from "kysely";
import type { Database } from "../core/types.js";
import { advanceHistoryRetirement } from "./history/index.js";
import { advanceCandidateRetirements } from "./materialized/index.js";
import { advanceProviderRetirement } from "./providers/index.js";

export async function advanceRetirement(db: Kysely<Database>, tenant: string) {
  const next = db
    .selectFrom("IndexCatalog")
    .select("generation")
    .where("tenant", "in", [tenant, ""])
    .where("status", "in", ["retired", "suspended"])
    .orderBy(sql`"retirementAt" asc nulls first`)
    .orderBy("generation")
    .limit(1)
    .forUpdate()
    .skipLocked();
  const item = await db
    .updateTable("IndexCatalog")
    .set({ retirementAt: sql<Date>`clock_timestamp()` })
    .where("generation", "in", next)
    .returning(["generation", "binding"])
    .executeTakeFirst();
  if (!item) return false;
  const { generation, binding } = item;
  if (await advanceCandidateRetirements(db, generation)) return true;
  if (await advanceHistoryRetirement(db, generation)) return true;
  if (await advanceProviderRetirement(db, generation)) return true;
  await db.transaction().execute(async (trx) => {
    const closing = await trx
      .selectFrom("IndexCatalog")
      .select("status")
      .where("generation", "=", generation)
      .where("status", "in", ["retired", "suspended"])
      .forUpdate()
      .executeTakeFirst();
    if (!closing) return;
    for (const table of [
      "IndexEntry",
      "IndexInput",
      "IndexComparison",
    ] as const) {
      const page = trx
        .selectFrom(table)
        .select(sql<string>`ctid`.as("tid"))
        .where("generation", "=", generation)
        .limit(128)
        .forUpdate();
      const { numDeletedRows } = await trx
        .deleteFrom(table)
        .where(sql<string>`ctid`, "in", page)
        .executeTakeFirst();
      if (Number(numDeletedRows) === 128) return;
    }
    if (await advanceRetryRetirement(trx, generation)) return;
    await trx
      .updateTable("IndexAction")
      .set({ outcome: "failed" })
      .where("generation", "=", generation)
      .where("outcome", "in", ["accepted", "running"])
      .where("action", "=", "rebuild")
      .execute();
    await trx
      .deleteFrom("IndexCatalog")
      .where("generation", "=", generation)
      .execute();
    await trx
      .deleteFrom("IndexDeployment")
      .where("binding", "=", binding)
      .where("deployed", "=", false)
      .where((eb) =>
        eb.not(
          eb.exists(
            trx
              .selectFrom("IndexCatalog")
              .select("generation")
              .where("binding", "=", binding),
          ),
        ),
      )
      .execute();
  });
  return true;
}
