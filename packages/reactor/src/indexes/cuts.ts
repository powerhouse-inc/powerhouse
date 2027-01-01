import { defaultIndexLimits, IndexQueryError } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import type { IndexBarrierOccurrence } from "./barrier.js";

export class IndexReadSuperseded extends IndexQueryError {
  constructor() {
    super("INDEX_UNAVAILABLE");
  }
}

export interface IndexReadCut {
  readonly snapshot: string;
  readonly expires: number;
}

export async function captureIndexCut(
  trx: Transaction<Database>,
  lifetime = defaultIndexLimits.snapshotLifetimeMs,
): Promise<IndexReadCut> {
  const expires = Date.now() + lifetime;
  const { snapshot } = await trx
    .selectNoFrom(sql<string>`pg_current_snapshot()::text`.as("snapshot"))
    .executeTakeFirstOrThrow();
  return { snapshot, expires };
}

export async function advancedAfterCut(
  db: Kysely<Database>,
  cut: IndexReadCut,
  occurrence: IndexBarrierOccurrence,
) {
  const { documentId, branch, scope, relationship, ordinal } = occurrence;
  if (cut.expires <= Date.now())
    throw new IndexQueryError("INDEX_CURSOR_STALE");
  const after = await db
    .selectFrom("IndexAdvance")
    .select(["affectsAccess", "groupChange"])
    .where("documentId", "=", documentId)
    .where("branch", "=", branch)
    .where("scope", "=", relationship ? "header" : scope)
    .where("through", ">=", ordinal)
    .where((eb) =>
      eb.or([eb("before", "is", null), eb("before", "<", ordinal)]),
    )
    .where(
      sql<boolean>`not pg_visible_in_snapshot(writer, ${cut.snapshot}::pg_snapshot)`,
    )
    .orderBy("affectsAccess", "desc")
    .orderBy("groupChange", "desc")
    .limit(1)
    .executeTakeFirst();
  if (after?.affectsAccess || after?.groupChange || cut.expires <= Date.now())
    throw new IndexQueryError("INDEX_CURSOR_STALE");
  return !!after;
}

export async function pruneIndexAdvances(db: Kysely<Database>) {
  const pageSize = 4096;
  const expired = sql<Date>`clock_timestamp() - ${defaultIndexLimits.snapshotLifetimeMs * 2} * interval '1 millisecond'`;
  const old = db
    .selectFrom("IndexAdvance")
    .select("id")
    .where("observedAt", "<", expired)
    .orderBy("observedAt")
    .orderBy("id")
    .limit(pageSize)
    .forUpdate()
    .skipLocked();
  const { numDeletedRows } = await db
    .deleteFrom("IndexAdvance")
    .where("id", "in", old)
    .executeTakeFirst();
  const fresh = db
    .selectFrom("IndexAdvance")
    .select("id")
    .where("observedAt", "is", null)
    .orderBy("id")
    .limit(pageSize)
    .forUpdate()
    .skipLocked();
  const { numUpdatedRows } = await db
    .updateTable("IndexAdvance")
    .set({ observedAt: sql<Date>`clock_timestamp()` })
    .where("id", "in", fresh)
    .executeTakeFirst();
  return (
    Number(numDeletedRows) === pageSize || Number(numUpdatedRows) === pageSize
  );
}
