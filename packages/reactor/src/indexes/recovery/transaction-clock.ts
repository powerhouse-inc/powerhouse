import { Kysely, sql, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import {
  HardenedPGliteDialect,
  type PGliteSession,
  requireIdlePGliteSession,
} from "../../storage/kysely/pglite-dialect.js";
import { indexSchema } from "../../storage/migrations/index-schema.js";

/** Only after draining every reader and writer on the old transaction clock. */
export async function rebaseIndexTransactions(trx: Transaction<Database>) {
  // No pinned read can survive the handoff. A dump can carry writer IDs
  // ahead of the new cluster, including its very next capture.
  await trx.deleteFrom("IndexAdvance").execute();
  await trx
    .updateTable("IndexInput")
    .set({ lastCapture: null })
    .where("lastCapture", ">=", sql<string>`pg_current_xact_id()`)
    .execute();

  // Preserve each unfinished scan's membership, including changes that
  // committed out of ticket order. FrozenTransactionId (2) precedes the
  // replacement cut. This transaction and every later one follow it.
  const schema = indexSchema(trx);
  await sql`
    update ${schema}."IndexRetryTicket" t set
      entered=case when not pg_visible_in_snapshot(t.entered,a."retryCut"::pg_snapshot)
        then pg_current_xact_id() else '2'::xid8 end,
      departed=case when t.departed is null then null
        when not pg_visible_in_snapshot(t.departed,a."retryCut"::pg_snapshot)
        then pg_current_xact_id() else '2'::xid8 end
    from ${schema}."IndexCatalog" c left join ${schema}."IndexAction" a
      on a.generation=c.generation and a."retryThrough" is not null
    where t.generation=c.generation and (a."retryCut" is not null
      or t.entered>=pg_current_xact_id() or t.departed>=pg_current_xact_id())
  `.execute(trx);
  await trx
    .updateTable("IndexAction")
    .set({ retryCut: sql<string>`format('%1$s:%1$s:',pg_current_xact_id())` })
    .where("retryThrough", "is not", null)
    .execute();
}

/**
 * Finish an offline, lossless PGlite major upgrade before opening any host.
 * Use a dedicated idle client and leave it exclusively to this call until it settles.
 * A rollback or backup restore still requires independent recovery admission.
 */
export async function finalizePGliteIndexMigration(pg: PGliteSession) {
  const db = new Kysely<Database>({ dialect: new HardenedPGliteDialect(pg) });
  try {
    await requireIdlePGliteSession(db, pg);
    await db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ name: string }>`
        select n.nspname as name from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid=t.tgrelid
        join pg_catalog.pg_namespace n on n.oid=c.relnamespace
        join pg_catalog.pg_proc p on p.oid=t.tgfoid
        where c.relname='IndexInput' and t.tgname='index_retry_outcome'
          and p.proname='index_retry_outcome' and p.pronamespace=n.oid
      `.execute(trx);
      for (const row of rows)
        await rebaseIndexTransactions(trx.withSchema(row.name));
    });
  } finally {
    await db.destroy();
  }
}
