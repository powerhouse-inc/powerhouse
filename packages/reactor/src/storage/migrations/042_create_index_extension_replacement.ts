import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema } from "./index-schema.js";

const historyOwners = ["IndexHistoryStream", "IndexFactCursor"] as const;
const domains = ["IndexProviderOutbox", ...historyOwners];
const detailChanges = [
  ["insert", "insert", "new"],
  ["delete", "delete", "old"],
  ["update", "update", "new"],
  ["previous", "update", "old"],
] as const;

async function historyReferences(
  db: Kysely<Database>,
  action: "restrict" | "cascade",
) {
  const schema = indexSchema(db);
  for (const name of historyOwners) {
    const constraint = sql.id(name + "_generation_fkey");
    await sql`alter table ${schema}.${sql.id(name)}
      drop constraint ${constraint},
      add constraint ${constraint} foreign key (generation)
        references ${schema}."IndexCatalog"(generation) on delete ${sql.raw(action)}`.execute(
      db,
    );
  }
}

async function capture(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexExtensionScan" (
    generation text not null, previous text not null, kind text not null,
    "scanAfter" text, primary key(generation, kind)
  )`.execute(db);
  await sql`create index idx_extension_previous on ${schema}."IndexExtensionScan" (previous,kind)`.execute(
    db,
  );
  await sql`create table ${schema}."IndexExtensionChange" (
    generation text not null, kind text not null, alias text not null, branch text not null,
    "documentId" text not null, slot text not null,
    revision text not null unique default gen_random_uuid()::text,
    "queuedAt" timestamptz not null default clock_timestamp(),
    primary key(generation,kind,alias,branch,"documentId",slot)
  )`.execute(db);
  await sql`create index idx_extension_queue on ${schema}."IndexExtensionChange" (generation,kind,"queuedAt",revision)`.execute(
    db,
  );
  await sql`create index idx_extension_purge on ${schema}."IndexExtensionChange" ("documentId") where "documentId" <> ''`.execute(
    db,
  );
  await sql`create index idx_extension_current on ${schema}."IndexProviderOutbox"
    (generation,alias,partition,"documentId",approval) where status <> 'deleting'`.execute(
    db,
  );
  await sql`create index idx_extension_retire on ${schema}."IndexProviderOutbox"
    (generation,resource) where status <> 'deleting'`.execute(db);
  for (const name of historyOwners) {
    await sql`create index ${sql.id(name + "_scan")} on ${schema}.${sql.id(name)} (generation,id)`.execute(
      db,
    );
  }
  await sql`create function ${schema}.start_extension_scan() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if NEW.replaces is null or NEW.status <> 'building' then return null; end if;
      perform generation from "IndexCatalog" where generation=NEW.replaces for update;
      insert into "IndexExtensionScan" (generation,previous,kind)
        select NEW.generation,NEW.replaces,item from unnest(array['provider','stream','facts']) item
        on conflict do nothing;
      return null;
    end $fn$`.execute(db);
  await sql`create trigger start_extension_scan after insert or update of replaces on ${schema}."IndexCatalog"
    for each row execute function ${schema}.start_extension_scan()`.execute(db);
  await sql`update ${schema}."IndexCatalog" set replaces=replaces where replaces is not null and status='building'`.execute(
    db,
  );
  await sql`create function ${schema}.queue_extension_change(
    source_generation text, domain text, source_alias text, source_branch text, doc text, item text
  ) returns void language plpgsql set search_path = pg_catalog, ${schema} as $fn$
  begin
    perform generation from "IndexCatalog"
      where generation=source_generation and status in ('active','building') for share;
    if not found then return; end if;
    if doc<>'' and exists(select from document_purges where "documentId"=doc) then return; end if;
    insert into "IndexExtensionChange" (generation,kind,alias,branch,"documentId",slot)
      select s.generation,domain,source_alias,source_branch,doc,item
      from "IndexExtensionScan" s join "IndexCatalog" g on g.generation=s.generation
      where s.kind=domain and (s.previous=source_generation or s.generation=source_generation)
        and g.status='building' and g.replaces=s.previous
      on conflict (generation,kind,alias,branch,"documentId",slot) do update
        set revision=excluded.revision,"queuedAt"=excluded."queuedAt";
  end $fn$`.execute(db);
  await sql`create function ${schema}.capture_extension_change() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare src record;
    begin
      if TG_OP='DELETE' then src:=OLD; else src:=NEW; end if;
      if TG_TABLE_NAME='IndexProviderOutbox' then
        if TG_OP='UPDATE' and (OLD.generation,OLD.alias,OLD.partition,OLD."documentId",OLD.approval)
          is distinct from (NEW.generation,NEW.alias,NEW.partition,NEW."documentId",NEW.approval) then
          perform queue_extension_change(OLD.generation,'provider',OLD.alias,OLD.partition,OLD."documentId",OLD.approval);
        end if;
        perform queue_extension_change(src.generation,'provider',src.alias,src.partition,src."documentId",src.approval);
      elsif TG_TABLE_NAME='IndexHistoryStream' then
        if TG_OP='UPDATE' and (OLD.generation,OLD.alias,OLD.branch,OLD."documentId",OLD.scope)
          is distinct from (NEW.generation,NEW.alias,NEW.branch,NEW."documentId",NEW.scope) then
          perform queue_extension_change(OLD.generation,'stream',OLD.alias,OLD.branch,OLD."documentId",OLD.scope);
        end if;
        perform queue_extension_change(src.generation,'stream',src.alias,src.branch,src."documentId",src.scope);
      else
        if TG_OP='UPDATE' and (OLD.generation,OLD.alias,OLD.branch)
          is distinct from (NEW.generation,NEW.alias,NEW.branch) then
          perform queue_extension_change(OLD.generation,'facts',OLD.alias,OLD.branch,'','');
        end if;
        perform queue_extension_change(src.generation,'facts',src.alias,src.branch,'','');
      end if;
      return null;
    end $fn$`.execute(db);
  for (const name of domains) {
    await sql`create trigger capture_extension_change after insert or update or delete on ${schema}.${sql.id(name)}
      for each row execute function ${schema}.capture_extension_change()`.execute(
      db,
    );
  }
  await sql`create function ${schema}.capture_extension_details() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if TG_TABLE_NAME='IndexHistoryEvent' then
        perform queue_extension_change(s.generation,'stream',s.alias,s.branch,s."documentId",s.scope)
          from "IndexHistoryStream" s join (select distinct stream from changed) d on d.stream=s.id;
      else
        perform queue_extension_change(c.generation,'facts',c.alias,c.branch,'','')
          from "IndexFactCursor" c join (select distinct cursor from changed) d on d.cursor=c.id;
      end if;
      return null;
    end $fn$`.execute(db);
  for (const name of ["IndexHistoryEvent", "IndexFact"]) {
    for (const [suffix, op, relation] of detailChanges) {
      await sql`create trigger ${sql.id("capture_extension_details_" + suffix)} after ${sql.raw(op)} on ${schema}.${sql.id(name)}
        referencing ${sql.raw(relation)} table as changed for each statement execute function ${schema}.capture_extension_details()`.execute(
        db,
      );
    }
  }
}

async function purge(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexHistoryCleanup" (
    "documentId" text primary key, "requestId" text not null
  )`.execute(db);
  await sql`create index idx_history_cleanup_document on ${schema}."IndexHistoryStream" ("documentId",id)`.execute(
    db,
  );
  await sql`create index idx_history_cleanup_fact on ${schema}."IndexFact" ("documentId",cursor,"factId")`.execute(
    db,
  );
  await sql`create function ${schema}.advance_history_cleanup(doc text, request text) returns boolean
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare target text; remaining integer:=128; removed integer;
    begin
      perform "documentId" from "IndexHistoryCleanup"
        where "documentId"=doc and "requestId"=request for update;
      if not found then return false; end if;

      for target in select id from "IndexHistoryStream"
        where "documentId"=doc order by id limit 128 for update
      loop
        delete from "IndexHistoryEvent" where stream=target and position in (
          select position from "IndexHistoryEvent" where stream=target order by position limit remaining);
        get diagnostics removed = row_count;
        remaining:=remaining-removed;
        delete from "IndexHistoryStream" where id=target
          and not exists(select from "IndexHistoryEvent" where stream=target);
        exit when remaining=0;
      end loop;
      with copies as (
        delete from "IndexHistoryCopy" where ctid in (
          select ctid from "IndexHistoryCopy" where "documentId"=doc limit 128 for update)
        returning tenant,adapter,version,revision,incarnation,"documentId"
      )
      insert into "IndexHistoryPurge" (tenant,adapter,version,revision,incarnation,"documentId","requestId")
        select tenant,adapter,version,revision,incarnation,"documentId",request from copies on conflict do nothing;
      with page as materialized (
        select cursor,"factId" from "IndexFact" where "documentId"=doc
          order by cursor,"factId" limit 128
      ), invalidated as (
        update "IndexFactCursor" set inventory='' where id in (select cursor from page)
        returning id
      )
      delete from "IndexFact" f using page p, invalidated i where f."documentId"=doc
        and f.cursor=p.cursor and f.cursor=i.id and f."factId"=p."factId";

      if exists(select from "IndexHistoryStream" where "documentId"=doc)
        or exists(select from "IndexFact" where "documentId"=doc)
        or exists(select from "IndexHistoryCopy" where "documentId"=doc)
      then return true; end if;
      delete from "IndexHistoryCleanup" where "documentId"=doc and "requestId"=request;
      return false;
    end $fn$`.execute(db);
  await sql`create function ${schema}.fence_index_history() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      delete from "IndexExtensionChange" where "documentId"=NEW."documentId";
      insert into "IndexHistoryCleanup" ("documentId","requestId")
        values (NEW."documentId",NEW."requestId")
        on conflict ("documentId") do update set "requestId"=excluded."requestId";
      perform advance_history_cleanup(NEW."documentId",NEW."requestId");
      return null;
    end $fn$`.execute(db);
  await sql`drop trigger purge_index_history on ${schema}.document_purges`.execute(
    db,
  );
  await sql`create trigger fence_index_history after insert or update on ${schema}.document_purges
    for each row execute function ${schema}.fence_index_history()`.execute(db);
}

export async function up(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`alter table ${schema}."IndexFactCursor" add column checkpoint text not null default ''`.execute(
    db,
  );
  await sql`drop trigger provider_generation_closed on ${schema}."IndexCatalog"`.execute(
    db,
  );
  await historyReferences(db, "restrict");
  await capture(db);
  await purge(db);
}

export async function down(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`drop trigger fence_index_history on ${schema}.document_purges`.execute(
    db,
  );
  await sql`create trigger purge_index_history after insert or update on ${schema}.document_purges
    for each row execute function ${schema}.purge_index_history()`.execute(db);
  await sql`update ${schema}.document_purges set "requestId"="requestId"
    where "documentId" in (select "documentId" from ${schema}."IndexHistoryCleanup")`.execute(
    db,
  );
  await sql`drop function ${schema}.fence_index_history(), ${schema}.advance_history_cleanup(text,text)`.execute(
    db,
  );
  for (const name of ["IndexHistoryEvent", "IndexFact"]) {
    for (const [suffix] of detailChanges) {
      await sql`drop trigger ${sql.id("capture_extension_details_" + suffix)} on ${schema}.${sql.id(name)}`.execute(
        db,
      );
    }
  }
  for (const name of domains) {
    await sql`drop trigger capture_extension_change on ${schema}.${sql.id(name)}`.execute(
      db,
    );
  }
  await sql`drop trigger start_extension_scan on ${schema}."IndexCatalog"`.execute(
    db,
  );
  await sql`drop function ${schema}.capture_extension_change(), ${schema}.capture_extension_details(),
    ${schema}.queue_extension_change(text,text,text,text,text,text), ${schema}.start_extension_scan()`.execute(
    db,
  );
  await sql`drop index ${schema}.idx_history_cleanup_document, ${schema}.idx_history_cleanup_fact,
    ${schema}.idx_extension_current, ${schema}.idx_extension_retire,
    ${schema}."IndexHistoryStream_scan", ${schema}."IndexFactCursor_scan"`.execute(
    db,
  );
  await sql`drop table ${schema}."IndexExtensionScan", ${schema}."IndexExtensionChange", ${schema}."IndexHistoryCleanup"`.execute(
    db,
  );
  await historyReferences(db, "cascade");
  await sql`alter table ${schema}."IndexFactCursor" drop column checkpoint`.execute(
    db,
  );
  await sql`create trigger provider_generation_closed after update of status or delete on ${schema}."IndexCatalog"
    for each row execute function ${schema}.withdraw_index_provider()`.execute(
    db,
  );
  await sql`update ${schema}."IndexProviderOutbox" o set
      status='deleting', revision=revision+1, checksum=null, receipt=null, evidence='', "queuedAt"=clock_timestamp()
      where status<>'deleting' and not exists (
        select from ${schema}."IndexCatalog" c where c.generation=o.generation and c.status in ('active','building'))`.execute(
    db,
  );
}
