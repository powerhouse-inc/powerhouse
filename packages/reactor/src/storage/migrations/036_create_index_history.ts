import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema } from "./index-schema.js";

export async function up(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexHistoryStream" (
    id text primary key default gen_random_uuid()::text,
    generation text not null references ${schema}."IndexCatalog"(generation) on delete cascade,
    alias text not null, "documentId" text not null, branch text not null, scope text not null,
    origin text not null, position integer not null check(position >= -1),
    through bigint not null check(through >= 0), receipt text not null,
    unique(generation, alias, branch, "documentId", scope)
  )`.execute(db);
  await sql`create index idx_history_document on ${schema}."IndexHistoryStream" ("documentId")`.execute(
    db,
  );
  await sql`create table ${schema}."IndexHistoryEvent" (
    stream text not null references ${schema}."IndexHistoryStream"(id) on delete cascade,
    position integer not null check(position >= 0), ordinal bigint not null check(ordinal > 0),
    occurrence text not null, "logicalId" text not null, content text not null,
    disposition text not null check(disposition in ('applied','superseded','retracted','correction','denied','failed')),
    links text not null, projected text,
    primary key(stream, position), unique(stream, occurrence)
  )`.execute(db);
  await sql`create table ${schema}."IndexFactCursor" (
    id text primary key default gen_random_uuid()::text,
    generation text not null references ${schema}."IndexCatalog"(generation) on delete cascade,
    alias text not null, branch text not null, origin text not null, tenant text not null,
    adapter text not null, version integer not null, revision text not null, incarnation text not null,
    through bigint not null check(through >= 0), receipt text not null, inventory text not null,
    unique(generation, alias, branch)
  )`.execute(db);
  await sql`create table ${schema}."IndexFact" (
    cursor text not null references ${schema}."IndexFactCursor"(id) on delete cascade,
    "documentId" text not null, "factId" text not null,
    sequence bigint not null check(sequence > 0), revision bigint not null check(revision > 0), fields text,
    primary key(cursor, "documentId", "factId"), unique(cursor, sequence)
  )`.execute(db);
  await sql`create index idx_fact_document on ${schema}."IndexFact" ("documentId")`.execute(
    db,
  );
  await sql`create table ${schema}."IndexHistoryCopy" (
    tenant text not null, adapter text not null, version integer not null, revision text not null,
    incarnation text not null, "documentId" text not null,
    primary key(tenant, adapter, version, revision, incarnation, "documentId")
  )`.execute(db);
  await sql`create index idx_history_copy_doc on ${schema}."IndexHistoryCopy" ("documentId")`.execute(
    db,
  );
  await sql`create table ${schema}."IndexHistoryPurge" (
    reference text not null unique default gen_random_uuid()::text, "attemptedAt" timestamptz,
    tenant text not null, adapter text not null, version integer not null, revision text not null,
    incarnation text not null, "documentId" text not null, "requestId" text not null,
    primary key(tenant, adapter, version, revision, incarnation, "documentId")
  )`.execute(db);
  await sql`create index idx_history_purge_queue on ${schema}."IndexHistoryPurge" (tenant, "attemptedAt" nulls first)`.execute(
    db,
  );
  await sql`create function ${schema}.purge_index_history() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      delete from "IndexHistoryStream" where "documentId" = NEW."documentId";
      insert into "IndexHistoryPurge" (tenant,adapter,version,revision,incarnation,"documentId","requestId")
        select c.tenant,c.adapter,c.version,c.revision,c.incarnation,NEW."documentId",NEW."requestId"
        from "IndexHistoryCopy" c where c."documentId" = NEW."documentId" on conflict do nothing;
      delete from "IndexHistoryCopy" where "documentId" = NEW."documentId";
      update "IndexFactCursor" set inventory = ''
        where id in (select cursor from "IndexFact" where "documentId" = NEW."documentId");
      delete from "IndexFact" where "documentId" = NEW."documentId";
      return null;
    end $fn$`.execute(db);
  await sql`create trigger purge_index_history after insert or update on ${schema}.document_purges
    for each row execute function ${schema}.purge_index_history()`.execute(db);
}

export async function down(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`drop trigger if exists purge_index_history on ${schema}.document_purges`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.purge_index_history()`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexHistoryPurge", ${schema}."IndexHistoryCopy", ${schema}."IndexFact", ${schema}."IndexFactCursor", ${schema}."IndexHistoryEvent", ${schema}."IndexHistoryStream"`.execute(
    db,
  );
}
