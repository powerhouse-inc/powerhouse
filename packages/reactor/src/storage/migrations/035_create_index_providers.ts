import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema } from "./index-schema.js";

export async function up(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexProviderOutbox" (
    resource text primary key,
    tenant text not null,
    store text not null,
    incarnation text not null,
    destination text not null,
    "providerIncarnation" text not null,
    generation text not null,
    binding text not null,
    approval text not null,
    partition text not null,
    input text not null,
    "documentId" text not null,
    alias text not null,
    "inputRevision" text not null,
    evidence text not null,
    revision integer not null check (revision > 0),
    checksum text,
    status text not null check (status in ('pending','applied','deleting')),
    receipt text,
    "queuedAt" timestamptz not null default clock_timestamp(),
    check ((status = 'deleting') = (checksum is null)),
    check ((status = 'applied') = (receipt is not null))
  )`.execute(db);
  await sql`create unique index idx_provider_current on ${schema}."IndexProviderOutbox"
    (input, tenant, approval) where status <> 'deleting'`.execute(db);
  await sql`create index idx_provider_source on ${schema}."IndexProviderOutbox" ("documentId", resource)`.execute(
    db,
  );
  await sql`create index idx_provider_generation on ${schema}."IndexProviderOutbox" (generation, resource)`.execute(
    db,
  );
  await sql`create index idx_provider_destination on ${schema}."IndexProviderOutbox" (tenant, destination, resource)`.execute(
    db,
  );
  await sql`create index idx_provider_approval on ${schema}."IndexProviderOutbox" (tenant, approval, status)`.execute(
    db,
  );
  await sql`create function ${schema}.withdraw_index_provider() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare
      source_id text;
      plan_generation text;
      purged_id text;
    begin
      if TG_TABLE_NAME = 'IndexInput' then
        source_id := OLD.id;
      elsif TG_TABLE_NAME = 'IndexCatalog' then
        if TG_OP = 'UPDATE' and NEW.status in ('active','building') then return null; end if;
        plan_generation := OLD.generation;
      else
        purged_id := NEW."documentId";
      end if;
      update "IndexProviderOutbox" set
        status = 'deleting', revision = revision + 1, checksum = null,
        receipt = null, evidence = '', "queuedAt" = clock_timestamp()
      where status <> 'deleting' and
        (input = source_id or generation = plan_generation or "documentId" = purged_id);
      return null;
    end $fn$`.execute(db);
  await sql`create trigger provider_input_deleted after delete on ${schema}."IndexInput"
    for each row execute function ${schema}.withdraw_index_provider()`.execute(
    db,
  );
  await sql`create trigger provider_generation_closed after update of status or delete on ${schema}."IndexCatalog"
    for each row execute function ${schema}.withdraw_index_provider()`.execute(
    db,
  );
  await sql`create trigger provider_source_purged after insert or update on ${schema}.document_purges
    for each row execute function ${schema}.withdraw_index_provider()`.execute(
    db,
  );
}

export async function down(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`drop trigger if exists provider_input_deleted on ${schema}."IndexInput"`.execute(
    db,
  );
  await sql`drop trigger if exists provider_generation_closed on ${schema}."IndexCatalog"`.execute(
    db,
  );
  await sql`drop trigger if exists provider_source_purged on ${schema}.document_purges`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.withdraw_index_provider()`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexProviderOutbox"`.execute(db);
}
