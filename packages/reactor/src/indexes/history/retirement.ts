import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import { acquirePurgeLocks } from "../../storage/kysely/document-purges.js";
import { indexSchema } from "../../storage/migrations/index-schema.js";
import { closing, retireChanges } from "../extension-replacement.js";

export const historyDomains = ["stream", "facts"] as const;

export async function removeStream(trx: Transaction<Database>, stream: string) {
  const page = await trx
    .selectFrom("IndexHistoryEvent")
    .select("position")
    .where("stream", "=", stream)
    .orderBy("position")
    .limit(128)
    .forUpdate()
    .execute();
  if (page.length)
    await trx
      .deleteFrom("IndexHistoryEvent")
      .where("stream", "=", stream)
      .where(
        "position",
        "in",
        page.map((row) => row.position),
      )
      .execute();
  if (page.length === 128) return true;
  await trx.deleteFrom("IndexHistoryStream").where("id", "=", stream).execute();
  return false;
}

export async function removeCursor(trx: Transaction<Database>, cursor: string) {
  const page = await trx
    .selectFrom("IndexFact")
    .select("sequence")
    .where("cursor", "=", cursor)
    .orderBy("sequence")
    .limit(128)
    .forUpdate()
    .execute();
  if (page.length)
    await trx
      .deleteFrom("IndexFact")
      .where("cursor", "=", cursor)
      .where(
        "sequence",
        "in",
        page.map((row) => row.sequence),
      )
      .execute();
  if (page.length === 128) return true;
  await trx.deleteFrom("IndexFactCursor").where("id", "=", cursor).execute();
  return false;
}

export function advanceHistoryRetirement(
  db: Kysely<Database>,
  generation: string,
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    if (!(await closing(trx, generation))) return false;
    const stream = await trx
      .selectFrom("IndexHistoryStream")
      .select("id")
      .where("generation", "=", generation)
      .orderBy("id")
      .limit(1)
      .forUpdate()
      .executeTakeFirst();
    if (stream && (await removeStream(trx, stream.id))) return true;
    const cursor = await trx
      .selectFrom("IndexFactCursor")
      .select("id")
      .where("generation", "=", generation)
      .orderBy("id")
      .limit(1)
      .forUpdate()
      .executeTakeFirst();
    if (cursor && (await removeCursor(trx, cursor.id))) return true;
    if (stream || cursor) {
      const more = await trx
        .selectFrom("IndexHistoryStream")
        .select("generation")
        .where("generation", "=", generation)
        .unionAll(
          trx
            .selectFrom("IndexFactCursor")
            .select("generation")
            .where("generation", "=", generation),
        )
        .limit(1)
        .executeTakeFirst();
      if (more) return true;
    }
    return retireChanges(trx, generation, historyDomains);
  });
}

export async function advanceHistoryPurge(
  db: Kysely<Database>,
  documentId: string,
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    await acquirePurgeLocks(trx, [documentId], "exclusive");
    const row = await trx
      .selectFrom("IndexHistoryCleanup")
      .select("requestId")
      .where("documentId", "=", documentId)
      .executeTakeFirst();
    if (!row) return false;
    const result = await sql<{
      pending: boolean;
    }>`select ${indexSchema(db)}.advance_history_cleanup(${documentId},${row.requestId}) as pending`.execute(
      trx,
    );
    return result.rows[0].pending;
  });
}
