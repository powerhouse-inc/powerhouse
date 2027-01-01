import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema, hasIndexSource } from "./index-schema.js";

export async function up(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexWriterProtocol"(
    singleton boolean primary key default true check(singleton),
    minimum integer not null check(minimum>0),
    enabled boolean not null default false
  )`.execute(db);
  await sql`insert into ${schema}."IndexWriterProtocol" (minimum,enabled)
    select 1,exists(select from ${schema}."IndexDeployment" where deployed)`.execute(
    db,
  );
  await sql`alter table ${schema}."IndexCatalog"
    add column "creationAfter" integer,
    add column "creationThrough" integer,
    add column "sourceAfter" text,
    add column "inputAfter" text`.execute(db);
  await sql`create index idx_index_child_target on ${schema}."Operation"
    (md5(action->'input'->>'targetId'), "documentId", "index" desc)
    where scope='document' and action->>'type' in ('ADD_RELATIONSHIP','REMOVE_RELATIONSHIP')
      and action->'input'->>'relationshipType'='child'`.execute(db);
  await sql`create index idx_index_certification_ordinal on ${schema}.operation_index_operations
    ("documentId",branch,ordinal)`.execute(db);
  await sql`create index idx_index_creation_inventory on ${schema}.operation_index_operations
    ("documentType",ordinal) where scope='document' and action->>'type'='CREATE_DOCUMENT'`.execute(
    db,
  );
  await sql`create function ${schema}.require_index_writer() returns trigger
    language plpgsql set search_path=pg_catalog,${schema} as $fn$
    declare
      required integer;
      active boolean;
      offered text:=current_setting('powerhouse.index_writer',true);
    begin
      select minimum,enabled into strict required,active from "IndexWriterProtocol";
      if offered=required::text then return NEW; end if;
      if active then
        raise exception 'Unsupported index writer protocol' using errcode='55000';
      end if;
      -- An older writer can preserve a previous producer stamp on an ordinary
      -- edit. Require proof again before a first deployment trusts this row.
      if jsonb_typeof(NEW.metadata)='object' then NEW.metadata:=NEW.metadata-'indexSource'; end if;
      return NEW;
    end $fn$`.execute(db);
  if (await hasIndexSource(db))
    await sql`create trigger require_index_writer before insert or update of
    content,"lastOperationOrdinal","lastOperationIndex","lastOperationHash","isDeleted","documentType",scope,branch,"documentId"
    on ${schema}."DocumentSnapshot" for each row execute function ${schema}.require_index_writer()`.execute(
      db,
    );
  await sql`create function ${schema}.reset_index_views() returns trigger
    language plpgsql set search_path=pg_catalog,${schema} as $fn$
    begin
      update "IndexCatalog" set status='suspended' where status in ('building','active');
      delete from "IndexRoute";
      return null;
    end $fn$`.execute(db);
  if (await hasIndexSource(db))
    await sql`create trigger reset_index_views after truncate on ${schema}."DocumentSnapshot"
    for each statement execute function ${schema}.reset_index_views()`.execute(
      db,
    );
}

export async function down(db: Kysely<Database>) {
  const schema = indexSchema(db);
  if (await hasIndexSource(db))
    await sql`drop trigger if exists reset_index_views on ${schema}."DocumentSnapshot"`.execute(
      db,
    );
  if (await hasIndexSource(db))
    await sql`drop trigger if exists require_index_writer on ${schema}."DocumentSnapshot"`.execute(
      db,
    );
  await sql`drop function if exists ${schema}.require_index_writer(),${schema}.reset_index_views()`.execute(
    db,
  );
  await sql`drop index if exists ${schema}.idx_index_child_target`.execute(db);
  await sql`drop index if exists ${schema}.idx_index_certification_ordinal`.execute(
    db,
  );
  await sql`drop index if exists ${schema}.idx_index_creation_inventory`.execute(
    db,
  );
  await sql`alter table ${schema}."IndexCatalog" drop column "creationAfter",drop column "creationThrough",drop column "sourceAfter",drop column "inputAfter"`.execute(
    db,
  );
  await sql`drop table ${schema}."IndexWriterProtocol"`.execute(db);
}
