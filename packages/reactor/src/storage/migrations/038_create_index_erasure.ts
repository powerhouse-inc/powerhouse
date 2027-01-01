import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema } from "./index-schema.js";

export async function up(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexExportStore" (tenant text primary key,providers boolean not null default true,recovery boolean not null default false)`.execute(
    db,
  );
  await sql`create table ${schema}."IndexErasureIntent" (
    tenant text not null references ${schema}."IndexExportStore"(tenant),
    "documentId" text not null,
    "requestId" text not null,
    "queuedAt" timestamptz not null default clock_timestamp(),
    "attemptedAt" timestamptz,
    "preparedAt" timestamptz,
    primary key ("documentId",tenant)
  )`.execute(db);
  await sql`create index index_unprepared_erasure on ${schema}."IndexErasureIntent" (tenant,"attemptedAt" nulls first,"queuedAt")
    where "preparedAt" is null`.execute(db);
  await sql`create table ${schema}."IndexErasure" (
    "documentId" text primary key references ${schema}."document_purges"("documentId") on delete cascade,
    "requestId" text not null,
    "queuedAt" timestamptz not null default clock_timestamp(),
    "attemptedAt" timestamptz
  )`.execute(db);
  await sql`create table ${schema}."IndexErasureReceipt" (
    "documentId" text not null references ${schema}."IndexErasure"("documentId") on delete cascade,
    tenant text not null,
    providers boolean not null,
    recovery boolean not null,
    "requestId" text not null,
    "confirmedAt" timestamptz,
    "completedAt" timestamptz,
    primary key ("documentId",tenant)
  )`.execute(db);
  await sql`create index index_erasure_debt on ${schema}."IndexErasure" ("attemptedAt" nulls first, "queuedAt")`.execute(
    db,
  );
  await sql`create table ${schema}."IndexErasureProbe" (
    "documentId" text references ${schema}."IndexErasure"("documentId") on delete cascade,
    probe text references ${schema}."IndexCandidateProbe"(id) on delete cascade,
    primary key ("documentId", probe)
  )`.execute(db);
  await sql`create index index_erasure_probe on ${schema}."IndexErasureProbe" (probe)`.execute(
    db,
  );
  // PostgreSQL orders simultaneous row triggers by name. Keep this ahead of
  // purge_index_candidates so direct-ID probes are still addressable.
  await sql`create function ${schema}.capture_index_erasure() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if TG_OP='INSERT' then
        lock table "IndexExportStore" in share mode;
        if exists (select 1 from "IndexExportStore" e where not exists (
          select 1 from "IndexErasureIntent" p where p.tenant=e.tenant and p."documentId"=NEW."documentId"
            and p."requestId"=NEW."requestId" and p."preparedAt" is not null
        )) then
          raise exception 'Index erasure journal has not acknowledged this request';
        end if;
      end if;
      delete from "IndexErasureIntent" where "documentId"=NEW."documentId" and "requestId"=NEW."requestId";
      insert into "IndexErasure" ("documentId","requestId")
        values (NEW."documentId",NEW."requestId")
        on conflict ("documentId") do update set "requestId"=excluded."requestId","attemptedAt"=null;
      if TG_OP='INSERT' then
        insert into "IndexErasureReceipt" ("documentId",tenant,"requestId",providers,recovery)
          select NEW."documentId",tenant,NEW."requestId",providers,recovery from "IndexExportStore";
      end if;
      insert into "IndexErasureProbe" ("documentId",probe)
        select NEW."documentId",id from "IndexCandidateProbe"
          where "targetId"=NEW."documentId" order by id for update
        on conflict do nothing;
      return null;
    end $fn$`.execute(db);
  await sql`create trigger capture_index_erasure after insert or update on ${schema}."document_purges"
    for each row execute function ${schema}.capture_index_erasure()`.execute(
    db,
  );
}

export async function down(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`drop trigger if exists capture_index_erasure on ${schema}."document_purges"`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.capture_index_erasure()`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexErasureProbe", ${schema}."IndexErasureReceipt", ${schema}."IndexErasure", ${schema}."IndexErasureIntent", ${schema}."IndexExportStore"`.execute(
    db,
  );
}
