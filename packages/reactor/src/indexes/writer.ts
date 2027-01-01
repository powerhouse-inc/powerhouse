import { IndexQueryError } from "document-model";
import {
  sql,
  type Kysely,
  type Transaction,
  type QueryExecutorProvider,
} from "kysely";
import type { Database } from "../core/types.js";
import { indexSchema } from "../storage/migrations/index-schema.js";

export const writerProtocol = 1;

const sourceNamespace = 1_347_571_014;
const sourceBuckets = 1024;
function lockSources(ids: readonly string[]) {
  return sql`select pg_advisory_xact_lock(${sql.lit(sourceNamespace)},bucket)
    from (select distinct hashtext(id) & ${sql.lit(sourceBuckets - 1)} as bucket
      from unnest(${[...new Set(ids)]}::text[]) as input(id)) as keys order by bucket`;
}

export async function lockIndexSources(
  transaction: QueryExecutorProvider,
  ids: readonly string[],
) {
  if (ids.length) await lockSources(ids).execute(transaction);
}

export async function declareIndexWriter(
  transaction: QueryExecutorProvider,
  ids: readonly string[] = [],
) {
  await sql`with locked as materialized (${lockSources(ids)})
    select set_config('powerhouse.index_writer',${String(writerProtocol)},true), count(*) from locked`.execute(
    transaction,
  );
}

export async function checkIndexProtocol(db: Kysely<Database>) {
  const schema = indexSchema(db);
  const required = await db
    .selectFrom("IndexWriterProtocol")
    .select("minimum")
    .where("singleton", "=", true)
    .executeTakeFirst();
  if (required?.minimum !== writerProtocol)
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const { rows } = await sql<{
    capture: boolean;
  }>`select count(*)=3 as capture from pg_catalog.pg_trigger
    where tgrelid=to_regclass(${schema.compile(db).sql + '."DocumentSnapshot"'})
    and tgname in ('capture_index_input','require_index_writer','reset_index_views')
    and tgenabled in ('O','A')`.execute(db);
  if (!rows[0]?.capture) throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export async function enableIndexProtocol(trx: Transaction<Database>) {
  await checkIndexProtocol(trx);
  await trx
    .updateTable("IndexWriterProtocol")
    .set({ enabled: true })
    .where("enabled", "=", false)
    .execute();
}
