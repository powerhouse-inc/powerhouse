import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema, hasIndexSource } from "./index-schema.js";

export async function up(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexCatalog" (
    generation text primary key,
    identity text not null,
    digest text not null,
    binding text not null,
    plan text not null,
    status text not null check (status in ('building', 'active', 'retired', 'suspended')),
    "scanAfter" text,
    "createdAt" timestamptz not null default now()
  )`.execute(db);
  await sql`create unique index idx_catalog_pinned on ${schema}."IndexCatalog" (binding, status)
    where status in ('active', 'building')`.execute(db);
  await sql`create table ${schema}."IndexAction" (
    "operationId" text primary key,
    actor text not null,
    binding text not null,
    action text not null check (action in ('retry', 'rebuild')),
    request text not null,
    payload text not null,
    generation text not null,
    "retryCut" text,
    "retryThrough" bigint,
    "retryAfter" bigint not null default 0,
    check (("retryCut" is null) = ("retryThrough" is null)),
    outcome text not null check (outcome in ('accepted', 'running', 'completed', 'failed')),
    "createdAt" timestamptz not null default clock_timestamp(),
    unique(actor, binding, action, request)
  )`.execute(db);
  await sql`create index idx_index_action_status on ${schema}."IndexAction" (generation, outcome)`.execute(
    db,
  );
  await sql`create unique index idx_index_retry_scan on ${schema}."IndexAction" (generation)
    where "retryThrough" is not null`.execute(db);
  await sql`create table ${schema}."IndexRetryTicket" (
    ticket bigint generated always as identity primary key,
    generation text not null references ${schema}."IndexCatalog" (generation) on delete cascade,
    input text unique,
    entered xid8 not null default pg_current_xact_id(),
    departed xid8,
    check ((input is null) = (departed is not null))
  )`.execute(db);
  await sql`create index idx_index_retry_range on ${schema}."IndexRetryTicket" (generation, ticket)`.execute(
    db,
  );
  await sql`create index idx_index_retry_open on ${schema}."IndexRetryTicket" (generation, ticket)
    where departed is null`.execute(db);
  await sql`create index idx_index_retry_cleanup on ${schema}."IndexRetryTicket" (generation, ticket)
    where departed is not null`.execute(db);
  await sql`create table ${schema}."IndexActionItem" (
    "operationId" text references ${schema}."IndexAction"("operationId") on delete cascade,
    input text not null,
    revision text not null,
    outcome text not null check (outcome in ('pending', 'completed', 'failed')),
    primary key ("operationId", input)
  )`.execute(db);
  await sql`create index idx_index_action_input on ${schema}."IndexActionItem" (input) where outcome = 'pending'`.execute(
    db,
  );
  await sql`create index idx_index_action_waiting on ${schema}."IndexActionItem" ("operationId") where outcome = 'pending'`.execute(
    db,
  );
  await sql`create unique index idx_index_action_summary on ${schema}."IndexActionItem" ("operationId",outcome) where outcome <> 'pending'`.execute(
    db,
  );
  await sql`create table ${schema}."IndexAudit" (
    correlation text primary key,
    tenant text not null,
    actor text not null,
    action text not null,
    revision text not null,
    outcome text not null check (outcome in ('allowed','denied','failed')),
    "occurredAt" timestamptz not null default clock_timestamp(),
    "expiresAt" timestamptz not null
  )`.execute(db);
  await sql`create index idx_index_audit_expiry on ${schema}."IndexAudit" ("expiresAt")`.execute(
    db,
  );
  await sql`create table ${schema}."IndexAdvance" (
    id bigint generated always as identity primary key,
    "documentId" text not null,
    branch text not null,
    scope text not null,
    before bigint,
    through bigint not null,
    writer xid8 not null default pg_current_xact_id(),
    "observedAt" timestamptz,
    "affectsAccess" boolean not null default true,
    "groupChange" boolean not null default false,
    "finalTuple" tid,
    unique(writer,"documentId",branch,scope)
  )`.execute(db);
  await sql`create index idx_index_advanced on ${schema}."IndexAdvance" ("documentId",branch,scope,through)`.execute(
    db,
  );
  await sql`create index idx_index_observed on ${schema}."IndexAdvance" ("observedAt" nulls first,id)`.execute(
    db,
  );
  await sql`create table ${schema}."IndexRoute" (
    generation text not null references ${schema}."IndexCatalog" (generation) on delete cascade,
    alias text not null,
    "documentType" text not null,
    version integer not null,
    paths jsonb not null,
    primary key (generation, alias, "documentType", version)
  )`.execute(db);
  await sql`create index idx_index_route_type on ${schema}."IndexRoute" ("documentType", generation)`.execute(
    db,
  );
  await sql`create table ${schema}."IndexInput" (
    id text primary key default gen_random_uuid()::text,
    generation text not null references ${schema}."IndexCatalog" (generation) on delete cascade,
    alias text not null,
    "documentId" text not null,
    branch text not null,
    "documentType" text,
    version integer,
    revision text not null default gen_random_uuid()::text,
    "queuedAt" timestamptz not null default clock_timestamp(),
    turn bigint generated by default as identity,
    deferrals integer not null default 0,
    outcome text not null default 'pending'
      check (outcome in ('pending', 'published', 'empty', 'failed', 'unknown')),
    failure text,
    "workRef" text not null default gen_random_uuid()::text,
    "changeNumber" bigint not null default 1,
    "lastCapture" xid8,
    unique (generation, alias, "documentId", branch)
  )`.execute(db);
  await sql`create index idx_index_work on ${schema}."IndexInput" (generation, turn, id) where outcome = 'pending'`.execute(
    db,
  );
  await sql`create index idx_index_errors on ${schema}."IndexInput" (generation, branch, outcome) where outcome in ('failed','unknown')`.execute(
    db,
  );
  await sql`create unique index idx_index_retry_reference on ${schema}."IndexInput" (generation, "workRef") where outcome = 'unknown'`.execute(
    db,
  );
  await sql`create index idx_index_document on ${schema}."IndexInput" ("documentId", branch)`.execute(
    db,
  );
  await sql`create table ${schema}."IndexEntry" (
    input text not null references ${schema}."IndexInput" (id) on delete cascade,
    position integer not null,
    generation text not null,
    branch text not null,
    "sortKey" bytea not null,
    entry text not null,
    primary key (input, position)
  )`.execute(db);
  // A prefix stays within the B-tree tuple bound even for large declared keys.
  await sql`create index idx_index_sparse on ${schema}."IndexInput" (generation, branch, id)
    where outcome in ('pending','unknown','failed')`.execute(db);
  await sql`create index idx_index_contributions on ${schema}."IndexEntry" (generation, branch, input, position)`.execute(
    db,
  );
  await sql`create index idx_index_seek on ${schema}."IndexEntry" (generation, branch, (substring("sortKey" from 1 for 1024)))`.execute(
    db,
  );
  await sql`create function ${schema}.index_path_changed(a jsonb, b jsonb, path text[]) returns boolean
    language plpgsql immutable set search_path = pg_catalog, ${schema} as $fn$
    declare i integer;
    begin
      if a is null or b is null or cardinality(path) = 0 then return a is distinct from b; end if;
      if jsonb_typeof(a) <> jsonb_typeof(b) then return true; end if;
      if jsonb_typeof(a) = 'array' then
        if jsonb_array_length(a) <> jsonb_array_length(b) or jsonb_array_length(a) > 100000 then return true; end if;
        for i in 0 .. jsonb_array_length(a)-1 loop
          if index_path_changed(a->i, b->i, path) then return true; end if;
        end loop;
        return false;
      end if;
      if jsonb_typeof(a) <> 'object' then return a is distinct from b; end if;
      return index_path_changed(a->path[1], b->path[1], path[2:]);
    end $fn$`.execute(db);
  await sql`create function ${schema}.capture_index_input() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare
      src record;
      latest record;
      route record;
      changed boolean;
      original boolean;
      path jsonb;
    begin
      if not exists(select from "IndexCatalog" where status in ('active','building')) then return null; end if;
      -- Deferred row events run in write order. Claim each scope once, then
      -- compare its original row with the actual last accepted row. Transition
      -- values never enter the index, even across statements or savepoints.
      for src in
        select OLD."documentId",OLD.branch,OLD.scope where TG_OP <> 'INSERT'
        union select NEW."documentId",NEW.branch,NEW.scope where TG_OP <> 'DELETE'
      loop
        if exists(select from document_purges where "documentId"=src."documentId") then continue; end if;
        original := TG_OP <> 'INSERT' and (OLD."documentId",OLD.branch,OLD.scope) =
          (src."documentId",src.branch,src.scope);
        select *,ctid as tuple into latest from "DocumentSnapshot" where "documentId"=src."documentId"
          and branch=src.branch and scope=src.scope;
        if not original and latest.id is null then continue; end if;
        insert into "IndexAdvance" as advance ("documentId",branch,scope,before,through,"affectsAccess","groupChange","finalTuple")
          values (src."documentId",src.branch,src.scope,case when original then OLD."lastOperationOrdinal" end,
            coalesce(latest."lastOperationOrdinal",OLD."lastOperationOrdinal"),
            not original or latest.id is distinct from OLD.id or latest."isDeleted" is distinct from OLD."isDeleted"
              or latest."documentType" is distinct from OLD."documentType"
              or (src.scope='auth' and latest.content is distinct from OLD.content)
              or (src.scope='document' and latest.content->'version' is distinct from OLD.content->'version'),
            coalesce(latest."documentType",OLD."documentType")='powerhouse/reactor-group',latest.tuple)
          on conflict (writer,"documentId",branch,scope) do update set
            through=excluded.through,"affectsAccess"=advance."affectsAccess" or excluded."affectsAccess",
            "groupChange"=advance."groupChange" or excluded."groupChange","finalTuple"=excluded."finalTuple"
          where advance."finalTuple" is distinct from excluded."finalTuple";
        if not found then continue; end if;
        for route in select generation,alias,paths from "IndexRoute"
          where ("documentType"=latest."documentType" or (original and "documentType"=OLD."documentType"))
            and paths ? src.scope
          order by generation,alias,version
        loop
          changed := not original or latest.id is distinct from OLD.id
            or latest."documentType" is distinct from OLD."documentType"
            or latest."isDeleted" is distinct from OLD."isDeleted"
            or (latest.metadata->'indexSource') is distinct from (OLD.metadata->'indexSource');
          if not changed then
            begin
              for path in select value from jsonb_array_elements(route.paths -> src.scope) loop
                changed := index_path_changed(OLD.content, latest.content, array(select jsonb_array_elements_text(path)));
                exit when changed;
              end loop;
            exception when data_exception or program_limit_exceeded then
              changed := true;
            end;
          end if;
          if changed then
            insert into "IndexInput" as work (generation,alias,"documentId",branch,"lastCapture")
              values (route.generation,route.alias,src."documentId",src.branch,pg_current_xact_id())
              on conflict (generation,alias,"documentId",branch) do update set
                revision=excluded.revision, "workRef"=excluded."workRef",
                "lastCapture"=excluded."lastCapture", "changeNumber"=work."changeNumber"+1,
                outcome='pending',failure=null,
                turn=case when work.outcome='pending' then work.turn else excluded.turn end,
                "queuedAt"=case when work.outcome='pending' then work."queuedAt" else excluded."queuedAt" end
              where work."lastCapture" is distinct from excluded."lastCapture";
          end if;
        end loop;
      end loop;
      return null;
    end $fn$`.execute(db);
  await sql`create function ${schema}.index_retry_outcome() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if TG_OP='UPDATE' and OLD.id=NEW.id and OLD.revision=NEW.revision
         and OLD.generation=NEW.generation and OLD."workRef"=NEW."workRef"
         and OLD.outcome=NEW.outcome and OLD.failure is not distinct from NEW.failure
      then return null; end if;
      if TG_OP<>'INSERT' and OLD.outcome='pending' then
        -- Terminal evidence is one anonymous marker per outcome. Never keep
        -- the input or its publication revision after settlement or purge.
        with settled as (
          delete from "IndexActionItem" where input=OLD.id and outcome='pending'
            and (TG_OP='DELETE' or NEW.revision <> revision or NEW.outcome <> 'pending')
          returning "operationId", revision
        )
        insert into "IndexActionItem" ("operationId",input,revision,outcome)
        select "operationId",gen_random_uuid()::text,'',
          case when TG_OP='UPDATE' and NEW.revision=revision and NEW.outcome in ('empty','published')
          then 'completed' else 'failed' end from settled
        on conflict do nothing;
      end if;
      if TG_OP<>'INSERT' and OLD.outcome='unknown' then
        update "IndexRetryTicket" set input=null, departed=pg_current_xact_id() where input=OLD.id;
      end if;
      if TG_OP<>'DELETE' and NEW.outcome='unknown' and NEW.failure is distinct from 'PH-DM-INDEX-REBUILD-VIEW' then
        insert into "IndexRetryTicket" (generation,input) values (NEW.generation,NEW.id);
      end if;
      return null;
    end $fn$`.execute(db);
  await sql`create trigger index_retry_outcome after insert or update or delete on ${schema}."IndexInput"
    for each row execute function ${schema}.index_retry_outcome()`.execute(db);
  if (await hasIndexSource(db))
    await sql`create constraint trigger capture_index_input after insert or update or delete on ${schema}."DocumentSnapshot"
    deferrable initially deferred for each row execute function ${schema}.capture_index_input()`.execute(
      db,
    );
  await sql`create function ${schema}.purge_index_input() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      delete from "IndexAdvance" where "documentId" = NEW."documentId";
      delete from "IndexInput" where "documentId" = NEW."documentId";
      return null;
    end $fn$`.execute(db);
  await sql`create trigger purge_index_input after insert or update on ${schema}.document_purges
    for each row execute function ${schema}.purge_index_input()`.execute(db);
}

export async function down(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`drop trigger if exists index_retry_outcome on ${schema}."IndexInput"`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.index_retry_outcome()`.execute(
    db,
  );
  if (await hasIndexSource(db))
    await sql`drop trigger if exists capture_index_input on ${schema}."DocumentSnapshot"`.execute(
      db,
    );
  await sql`drop trigger if exists purge_index_input on ${schema}.document_purges`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.capture_index_input(), ${schema}.purge_index_input(), ${schema}.index_path_changed(jsonb,jsonb,text[])`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexAdvance", ${schema}."IndexAudit", ${schema}."IndexActionItem", ${schema}."IndexRetryTicket", ${schema}."IndexAction"`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexEntry", ${schema}."IndexInput", ${schema}."IndexRoute", ${schema}."IndexCatalog"`.execute(
    db,
  );
}
