import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema } from "./index-schema.js";

export async function up(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexBarrierOrigin" (
    tenant text primary key,
    store text not null default gen_random_uuid()::text,
    incarnation text not null default gen_random_uuid()::text,
    "logIncarnation" text not null default gen_random_uuid()::text
  )`.execute(db);
  await sql`create table ${schema}."IndexBarrier" (
    reference text primary key,
    tenant text not null references ${schema}."IndexBarrierOrigin" (tenant) on delete cascade,
    principal text not null,
    route text not null,
    origin text not null,
    kind text not null check(kind in ('job','unchanged','composite')),
    "jobId" text,
    "expiresAt" timestamptz not null,
    count integer not null check(count >= 0),
    evidence text not null,
    members text not null
  )`.execute(db);
  await sql`create index idx_index_barrier_expiry on ${schema}."IndexBarrier" ("expiresAt")`.execute(
    db,
  );
  await sql`create index idx_index_barrier_job on ${schema}."IndexBarrier" (tenant,"jobId") where "jobId" is not null`.execute(
    db,
  );
  await sql`create table ${schema}."IndexBarrierPosition" (
    reference text not null references ${schema}."IndexBarrier" (reference) on delete cascade,
    position integer not null,
    ordinal bigint not null,
    "documentId" text not null,
    "targetId" text,
    primary key(reference,position)
  )`.execute(db);
  await sql`create index idx_barrier_document on ${schema}."IndexBarrierPosition" ("documentId")`.execute(
    db,
  );
  await sql`create index idx_barrier_target on ${schema}."IndexBarrierPosition" ("targetId") where "targetId" is not null`.execute(
    db,
  );
  await sql`create function ${schema}.purge_index_barriers() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      delete from "IndexBarrier" where reference in (
        select reference from "IndexBarrierPosition"
        where "documentId" = NEW."documentId" or "targetId" = NEW."documentId"
      );
      return null;
    end $fn$`.execute(db);
  await sql`create trigger purge_index_barriers after insert or update on ${schema}.document_purges
    for each row execute function ${schema}.purge_index_barriers()`.execute(db);
}

export async function down(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`drop trigger if exists purge_index_barriers on ${schema}.document_purges`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.purge_index_barriers()`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexBarrierPosition", ${schema}."IndexBarrier", ${schema}."IndexBarrierOrigin"`.execute(
    db,
  );
}
