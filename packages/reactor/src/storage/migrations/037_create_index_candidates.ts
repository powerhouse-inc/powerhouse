import { sql, type Kysely, type RawBuilder } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema, hasIndexSource } from "./index-schema.js";

async function startCapture(db: Kysely<Database>) {
  const schema = indexSchema(db);
  const retry = sql`on conflict (generation,alias,"documentId",branch) do update
      set pending=true, revision=excluded.revision,
        turn=case when captured.pending then captured.turn else excluded.turn end,
        "queuedAt"=case when captured.pending then captured."queuedAt" else excluded."queuedAt" end`;
  await sql`create function ${schema}.install_candidate_routes() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if NEW.status in ('active','building') and NEW.plan::json->>'execution'='materialized' then
        if exists(select 1 from json_array_elements(NEW.plan::json->'dependencies') dep
          where dep->>'kind'='drive-folder') then
          perform id from "IndexCandidateDrive" where id=1 for update;
        end if;
        insert into "IndexCandidateRoute"(generation,alias,kind,"scanAfter")
          select distinct NEW.generation,dep->>'alias',dep->>'kind',
            case when dep->>'kind'='drive-folder' then null else '' end
          from json_array_elements(NEW.plan::json->'dependencies') dep
          where dep->>'kind' in ('drive-folder','operations','external')
          on conflict do nothing;
      end if;
      return null;
    end $fn$`.execute(db);
  await sql`create trigger install_candidate_routes after insert or update of plan on ${schema}."IndexCatalog"
    for each row execute function ${schema}.install_candidate_routes()`.execute(
    db,
  );
  await sql`update ${schema}."IndexCatalog" set plan=plan where status in ('active','building')`.execute(
    db,
  );

  await sql`create function ${schema}.capture_candidate_stream() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare src record;
    begin
      if TG_OP='DELETE' then src:=OLD; else src:=NEW; end if;
      insert into "IndexCandidateInput" as captured (generation,alias,"documentId",branch,kind)
        select generation,alias,src."documentId",src.branch,kind from "IndexCandidateRoute"
        where generation=src.generation and alias=src.alias and kind='operations'
          and not exists(select 1 from document_purges where "documentId"=src."documentId")
        ${retry};
      return null;
    end $fn$`.execute(db);
  await sql`create trigger capture_candidate_stream after insert or update of receipt or delete on ${schema}."IndexHistoryStream"
    for each row execute function ${schema}.capture_candidate_stream()`.execute(
    db,
  );
  const captureFacts = (owners: RawBuilder<unknown>) => sql`
      insert into "IndexCandidateInput" as captured (generation,alias,"documentId",branch,kind)
        select distinct c.generation,c.alias,d."documentId",c.branch,r.kind from ${owners} d
          join "IndexFactCursor" c on c.id=d.cursor
          join "IndexCandidateRoute" r on r.generation=c.generation and c.alias=r.alias and r.kind='external'
          where not exists(select 1 from document_purges where "documentId"=d."documentId")
          order by 1,2,3,4
          ${retry}`;
  await sql`create function ${schema}.capture_candidate_facts() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if TG_TABLE_NAME='IndexFactCursor' then
        ${captureFacts(sql`(select cursor,"documentId" from "IndexFact" where cursor=OLD.id)`)};
        return OLD;
      elsif TG_OP='UPDATE' then
        ${captureFacts(sql`(select cursor,"documentId" from changed union select cursor,"documentId" from previous)`)};
      else
        ${captureFacts(sql`changed`)};
      end if;
      return null;
    end $fn$`.execute(db);
  await sql`create trigger capture_candidate_cursor before delete on ${schema}."IndexFactCursor"
    for each row execute function ${schema}.capture_candidate_facts()`.execute(
    db,
  );
  for (const op of ["insert", "delete", "update"]) {
    const relation =
      op === "delete"
        ? sql`old table as changed`
        : op === "update"
          ? sql`new table as changed old table as previous`
          : sql`new table as changed`;
    await sql`create trigger ${sql.id("capture_candidate_facts_" + op)} after ${sql.raw(op)} on ${schema}."IndexFact"
      referencing ${relation} for each statement execute function ${schema}.capture_candidate_facts()`.execute(
      db,
    );
  }
  await sql`insert into ${schema}."IndexCandidateInput" (generation,alias,"documentId",branch,kind)
    select s.generation,s.alias,s."documentId",s.branch,r.kind from ${schema}."IndexHistoryStream" s
      join ${schema}."IndexCandidateRoute" r on r.generation=s.generation and r.alias=s.alias and r.kind='operations'
    union
    select c.generation,c.alias,f."documentId",c.branch,r.kind from ${schema}."IndexFact" f
      join ${schema}."IndexFactCursor" c on c.id=f.cursor
      join ${schema}."IndexCandidateRoute" r on r.generation=c.generation and c.alias=r.alias and r.kind='external'
    on conflict do nothing`.execute(db);

  await sql`create function ${schema}.queue_candidate_drive(owner_id text, owner_branch text) returns void
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      perform generation from "IndexCatalog" where generation in (
        select generation from "IndexCandidateRoute" where kind='drive-folder'
      ) order by generation for share;
      insert into "IndexCandidateInput" as captured (generation,alias,"documentId",branch,kind)
        select generation,alias,owner_id,owner_branch,kind from "IndexCandidateRoute" where kind='drive-folder'
          and not exists(select 1 from document_purges where "documentId"=owner_id)
          order by generation,alias for key share ${retry};
    end $fn$`.execute(db);
  await sql`create function ${schema}.capture_candidate_drive() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare src record;
    begin
      if TG_OP='DELETE' then src:=OLD; else src:=NEW; end if;
      if TG_OP='UPDATE' and OLD."documentType" in ('powerhouse/document-drive','powerhouse/reactor-drive')
        and OLD.scope in ('global','header','document')
        and (OLD."documentId",OLD.branch,OLD."documentType",OLD.scope) is distinct from
            (NEW."documentId",NEW.branch,NEW."documentType",NEW.scope) then
        perform queue_candidate_drive(OLD."documentId",OLD.branch);
      end if;
      if src."documentType" in ('powerhouse/document-drive','powerhouse/reactor-drive') and src.scope in ('global','header','document') then
        perform queue_candidate_drive(src."documentId",src.branch);
      end if;
      return null;
    end $fn$`.execute(db);
  if (await hasIndexSource(db))
    await sql`create trigger capture_candidate_drive after insert or delete or update on ${schema}."DocumentSnapshot"
    for each row execute function ${schema}.capture_candidate_drive()`.execute(
      db,
    );
  await sql`create function ${schema}.capture_candidate_edges() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare owner record;
    begin
      if not exists(select 1 from "IndexCandidateRoute" where kind='drive-folder') then return null; end if;
      for owner in select distinct "documentId",branch from "DocumentSnapshot"
        where "documentId" in (NEW."sourceId",OLD."sourceId") and scope='header'
          and "documentType" in ('powerhouse/document-drive','powerhouse/reactor-drive')
        order by 1,2
      loop
        perform queue_candidate_drive(owner."documentId",owner.branch);
      end loop;
      return null;
    end $fn$`.execute(db);
  if (await hasIndexSource(db, "DocumentRelationship"))
    await sql`create trigger capture_candidate_edges after insert or delete or update on ${schema}."DocumentRelationship"
    for each row execute function ${schema}.capture_candidate_edges()`.execute(
      db,
    );
  await sql`create function ${schema}.capture_index_drive_nodes() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare drive text;
    begin
      perform id from "IndexCandidateDrive" where "schemaName"=TG_TABLE_SCHEMA for share;
      if not found or not exists(select 1 from "IndexCandidateRoute" where kind='drive-folder') then return null; end if;
      if TG_OP='UPDATE' then
        for drive in select "driveId" from changed union select "driveId" from previous order by 1
        loop
          perform queue_candidate_drive(drive,'main');
        end loop;
      else
        for drive in select distinct "driveId" from changed order by 1
        loop
          perform queue_candidate_drive(drive,'main');
        end loop;
      end if;
      return null;
    end $fn$`.execute(db);
}

async function stopCapture(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`drop trigger if exists install_candidate_routes on ${schema}."IndexCatalog"`.execute(
    db,
  );
  await sql`drop trigger if exists capture_candidate_stream on ${schema}."IndexHistoryStream"`.execute(
    db,
  );
  for (const op of ["insert", "delete", "update"]) {
    await sql`drop trigger if exists ${sql.id("capture_candidate_facts_" + op)} on ${schema}."IndexFact"`.execute(
      db,
    );
  }
  await sql`drop trigger if exists capture_candidate_cursor on ${schema}."IndexFactCursor"`.execute(
    db,
  );
  if (await hasIndexSource(db))
    await sql`drop trigger if exists capture_candidate_drive on ${schema}."DocumentSnapshot"`.execute(
      db,
    );
  if (await hasIndexSource(db, "DocumentRelationship"))
    await sql`drop trigger if exists capture_candidate_edges on ${schema}."DocumentRelationship"`.execute(
      db,
    );
  await sql`drop function if exists ${schema}.capture_index_drive_nodes() cascade`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.install_candidate_routes(), ${schema}.capture_candidate_stream(),
    ${schema}.capture_candidate_facts(),${schema}.capture_candidate_drive(),${schema}.capture_candidate_edges(),
    ${schema}.queue_candidate_drive(text,text)`.execute(db);
}

export async function up(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexCandidateRoute" (
    generation text not null references ${schema}."IndexCatalog"(generation) on delete cascade,
    alias text not null,kind text not null check(kind in ('operations','external','drive-folder')),
    "scanAfter" text, primary key(generation,alias)
  )`.execute(db);
  await sql`create table ${schema}."IndexCandidateDrive" (
    id integer primary key check(id=1), "schemaName" text
  )`.execute(db);
  await sql`insert into ${schema}."IndexCandidateDrive"(id) values (1)`.execute(
    db,
  );
  await sql`create table ${schema}."IndexCandidateInput" (
    id text primary key default gen_random_uuid()::text,
    generation text not null references ${schema}."IndexCatalog"(generation) on delete cascade,
    alias text not null, "documentId" text not null, branch text not null,
    source text references ${schema}."IndexInput"(id) on delete cascade,
    kind text not null check(kind in ('model','operations','external','drive-folder')),
    revision text not null default gen_random_uuid()::text,
    "queuedAt" timestamptz not null default clock_timestamp(),
    turn bigint generated by default as identity,
    pending boolean not null default true, receipt text,
    unique(generation,alias,"documentId",branch),
    check((kind='model' and source is not null and source=id) or (kind<>'model' and source is null))
  )`.execute(db);
  await sql`create index idx_candidate_synthetic on ${schema}."IndexCandidateInput"(generation,id) where source is null`.execute(
    db,
  );
  await sql`create index idx_candidate_source on ${schema}."IndexCandidateInput"(source) where source is not null`.execute(
    db,
  );
  await sql`create index idx_candidate_document on ${schema}."IndexCandidateInput"("documentId")`.execute(
    db,
  );
  await sql`create index idx_candidate_capture on ${schema}."IndexCandidateInput"(generation,turn,id) where pending`.execute(
    db,
  );
  await sql`create table ${schema}."IndexCandidateProbe" (
    id text primary key,
    generation text not null references ${schema}."IndexCatalog"(generation) on delete cascade,
    branch text not null, binding text not null, lookup text not null,
    "targetAlias" text not null, "targetId" text,
    revision bigint not null default 0 check (revision >= 0),
    "changedAt" timestamptz not null default clock_timestamp(),
    purging boolean not null default false,
    unique (generation, branch, binding, lookup)
  )`.execute(db);
  await sql`create index idx_candidate_target_id on ${schema}."IndexCandidateProbe"
    using hash ("targetId") where "targetId" is not null`.execute(db);
  await sql`create index idx_candidate_purging on ${schema}."IndexCandidateProbe"(id) where purging`.execute(
    db,
  );
  for (const kind of ["Target", "Watch"] as const) {
    const name = sql.id("IndexCandidate" + kind);
    const state =
      kind === "Watch"
        ? sql`, observed bigint not null, positive boolean not null`
        : sql``;
    await sql`create table ${schema}.${name} (
      probe text not null references ${schema}."IndexCandidateProbe"(id) on delete cascade,
      input text not null references ${schema}."IndexCandidateInput"(id) on delete cascade,
      position integer not null check (position >= 0),
      binding text not null, member text not null, revision text not null ${state},
      primary key (input, position, binding)
    )`.execute(db);
    await sql`create index on ${schema}.${name} (probe, input, position)`.execute(
      db,
    );
  }
  await sql`create table ${schema}."IndexCandidateInvalidation" (
    probe text not null references ${schema}."IndexCandidateProbe"(id) on delete cascade,
    generation text not null references ${schema}."IndexCatalog"(generation) on delete cascade,
    revision bigint not null, "queuedAt" timestamptz not null,
    "afterInput" text not null default '', "afterPosition" integer not null default -1,
    primary key(probe, revision)
  )`.execute(db);
  await sql`create index idx_candidate_work on ${schema}."IndexCandidateInvalidation"
    (generation,"queuedAt",probe,revision)`.execute(db);
  await sql`create table ${schema}."IndexCandidateFence" (
    input text primary key references ${schema}."IndexCandidateInput"(id) on delete cascade,
    generation text not null references ${schema}."IndexCatalog"(generation) on delete cascade,
    branch text not null, revision text not null
  )`.execute(db);
  await sql`create index idx_candidate_fence on ${schema}."IndexCandidateFence" (generation, branch)`.execute(
    db,
  );

  await sql`create function ${schema}.queue_index_candidate() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if NEW.purging or exists(select 1 from "IndexCandidateWatch" where probe = NEW.id) then
        insert into "IndexCandidateInvalidation" (generation,probe,revision,"queuedAt")
          values (NEW.generation,NEW.id,NEW.revision,NEW."changedAt");
      end if;
      return null;
    end $fn$`.execute(db);
  await sql`create trigger queue_index_candidate after update of revision on ${schema}."IndexCandidateProbe"
    for each row when (NEW.revision > OLD.revision) execute function ${schema}.queue_index_candidate()`.execute(
    db,
  );

  await sql`create function ${schema}.drop_index_candidate_input() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if not exists (select 1 from "IndexCatalog" where generation=OLD.generation and status in ('active','building')) then return OLD; end if;
      perform id from "IndexCandidateProbe"
        where id in (
          select probe from "IndexCandidateTarget" where input = OLD.id
          union select probe from "IndexCandidateWatch" where input = OLD.id
        ) order by id for update;
      update "IndexCandidateProbe" set revision = revision + 1, "changedAt" = clock_timestamp()
        where not purging and id in (select probe from "IndexCandidateTarget" where input = OLD.id);
      delete from "IndexCandidateProbe" p
        where not p.purging and p.id in (
          select probe from "IndexCandidateTarget" where input = OLD.id
          union select probe from "IndexCandidateWatch" where input = OLD.id
        )
        and not exists (select 1 from "IndexCandidateTarget" where probe = p.id and input <> OLD.id)
        and not exists (select 1 from "IndexCandidateWatch" where probe = p.id and input <> OLD.id);
      return OLD;
    end $fn$`.execute(db);
  await sql`create trigger drop_index_candidate_input before delete on ${schema}."IndexCandidateInput"
    for each row execute function ${schema}.drop_index_candidate_input()`.execute(
    db,
  );

  await sql`create function ${schema}.purge_index_candidates() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      update "IndexCandidateProbe" set revision = revision + 1, purging = true,
        "changedAt" = clock_timestamp(), "targetId" = null
        where id in (select id from "IndexCandidateProbe" where "targetId" = NEW."documentId" order by id for update);
      delete from "IndexCandidateInput" where "documentId"=NEW."documentId" and source is null;
      return null;
    end $fn$`.execute(db);
  await sql`create trigger purge_index_candidates after insert or update on ${schema}.document_purges
    for each row execute function ${schema}.purge_index_candidates()`.execute(
    db,
  );

  await sql`create function ${schema}.retire_index_candidates() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      delete from "IndexCandidateRoute" where generation = NEW.generation;
      return null;
    end $fn$`.execute(db);
  await sql`create trigger retire_index_candidates after update of status on ${schema}."IndexCatalog"
    for each row when (NEW.status in ('retired','suspended')) execute function ${schema}.retire_index_candidates()`.execute(
    db,
  );

  await startCapture(db);
  await sql`update ${schema}."IndexInput" set outcome='pending', revision=gen_random_uuid()::text
    where generation in (select generation from ${schema}."IndexCatalog" where status in ('active','building')
      and plan::json->>'execution'='materialized') and outcome <> 'pending'`.execute(
    db,
  );
}

export async function down(db: Kysely<Database>): Promise<void> {
  await stopCapture(db);
  const schema = indexSchema(db);
  await sql`drop trigger if exists retire_index_candidates on ${schema}."IndexCatalog"`.execute(
    db,
  );
  await sql`drop trigger if exists purge_index_candidates on ${schema}.document_purges`.execute(
    db,
  );
  await sql`drop trigger if exists drop_index_candidate_input on ${schema}."IndexCandidateInput"`.execute(
    db,
  );
  await sql`drop trigger if exists queue_index_candidate on ${schema}."IndexCandidateProbe"`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.retire_index_candidates(), ${schema}.purge_index_candidates(),
    ${schema}.drop_index_candidate_input(), ${schema}.queue_index_candidate()`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexCandidateInvalidation", ${schema}."IndexCandidateWatch",
    ${schema}."IndexCandidateTarget", ${schema}."IndexCandidateFence", ${schema}."IndexCandidateProbe",
    ${schema}."IndexCandidateInput", ${schema}."IndexCandidateDrive", ${schema}."IndexCandidateRoute"`.execute(
    db,
  );
}
