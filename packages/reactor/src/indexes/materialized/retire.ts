import { IndexQueryError } from "document-model";
import { sql, type Kysely } from "kysely";
import type { Database } from "../../core/types.js";

const pageSize = 128;

async function removeMembers(
  trx: Kysely<Database>,
  table: "IndexCandidateWatch" | "IndexCandidateTarget",
  ids: readonly string[],
): Promise<boolean> {
  const page = await trx
    .selectFrom(table)
    .select(["input", "position", "binding"])
    .where("input", "in", ids)
    .orderBy("input")
    .orderBy("position")
    .orderBy("binding")
    .limit(pageSize + 1)
    .execute();
  const end = page.at(Math.min(pageSize, page.length) - 1);
  if (!end) return false;
  await trx
    .deleteFrom(table)
    .where("input", "in", ids)
    .where(
      sql<boolean>`(input,position,binding) <= (${end.input},${end.position},${end.binding})`,
    )
    .execute();
  return page.length > pageSize;
}

async function advance(
  trx: Kysely<Database>,
  generation: string,
): Promise<boolean> {
  const owner = await trx
    .selectFrom("IndexCatalog")
    .select("status")
    .where("generation", "=", generation)
    .forUpdate()
    .executeTakeFirst();
  if (!owner) return false;
  if (owner.status !== "retired" && owner.status !== "suspended")
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const inputs = await trx
    .selectFrom("IndexCandidateInput")
    .select("id")
    .where("generation", "=", generation)
    .orderBy("alias")
    .orderBy("documentId")
    .orderBy("branch")
    .limit(pageSize)
    .forUpdate()
    .execute();
  if (inputs.length) {
    const ids = inputs.map((row) => row.id);
    if (await removeMembers(trx, "IndexCandidateWatch", ids)) return true;
    if (await removeMembers(trx, "IndexCandidateTarget", ids)) return true;
    await trx
      .deleteFrom("IndexCandidateInput")
      .where("id", "in", ids)
      .execute();
    return true;
  }
  const pending = trx
    .selectFrom("IndexCandidateInvalidation")
    .select(["probe", "revision"])
    .where("generation", "=", generation)
    .orderBy("queuedAt")
    .orderBy("probe")
    .orderBy("revision")
    .limit(pageSize);
  const dropped = await trx
    .deleteFrom("IndexCandidateInvalidation")
    .where(sql<boolean>`(probe,revision) in (${pending})`)
    .executeTakeFirst();
  if (dropped.numDeletedRows) return true;
  const probes = await trx
    .selectFrom("IndexCandidateProbe")
    .select("id")
    .where("generation", "=", generation)
    .orderBy("branch")
    .orderBy("binding")
    .orderBy("lookup")
    .limit(pageSize)
    .execute();
  if (!probes.length) return false;
  const ids = probes.map((row) => row.id);
  await trx
    .selectFrom("IndexCandidateProbe")
    .select("id")
    .where("id", "in", ids)
    .orderBy("id")
    .forUpdate()
    .execute();
  await trx.deleteFrom("IndexCandidateProbe").where("id", "in", ids).execute();
  return true;
}

export async function advanceCandidateRetirements(
  db: Kysely<Database>,
  generation: string,
): Promise<boolean> {
  if (db.isTransaction) return advance(db, generation);
  return db.transaction().execute((trx) => advance(trx, generation));
}
