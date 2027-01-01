import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema } from "./index-schema.js";

export async function up(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`alter table ${schema}."IndexCatalog"
    add column tenant text not null default '',
    add column incarnation text not null default '',
    add column replaces text,
    add column "predecessorAfter" text,
    add column "feedsAfter" text,
    add column "inspectAfter" text,
    add column "retirementAt" timestamptz,
    add column "inspectAt" timestamptz not null default (clock_timestamp()+ interval '1 hour')`.execute(
    db,
  );
  await sql`create index idx_index_retirement on ${schema}."IndexCatalog"(tenant,"retirementAt" nulls first, generation)
    where status in ('retired','suspended')`.execute(db);
  await sql`create index idx_index_predecessor on ${schema}."IndexCatalog" (replaces) where status='building'`.execute(
    db,
  );
  await sql`create index idx_index_previous on ${schema}."IndexInput" (generation,id)`.execute(
    db,
  );
  await sql`create table ${schema}."IndexRestrictionSet" (
    tenant text not null,
    revision text not null,
    rules text not null,
    primary key (tenant, revision)
  )`.execute(db);
  await sql`create table ${schema}."IndexDeployment" (
    binding text primary key,
    tenant text not null,
    incarnation text not null,
    deployed boolean not null,
    "policyRevision" text not null default '',
    dependencies jsonb not null default '[]' check (jsonb_typeof(dependencies)='array'),
    "journalRequired" boolean not null default false,
    authority text not null default '',
    "idleSince" timestamptz,
    revision text not null default gen_random_uuid()::text
  )`.execute(db);
  await sql`create index idx_index_deployment_wait on ${schema}."IndexDeployment"(tenant, "idleSince", binding) where deployed`.execute(
    db,
  );
  await sql`create index idx_index_deployment_authority on ${schema}."IndexDeployment"(authority)`.execute(
    db,
  );
  await sql`create table ${schema}."IndexWithdrawal" (
    authority text primary key,
    tenant text not null,
    "policyRevision" text not null,
    bindings text[] not null,
    generations text[] not null,
    "journalRequired" boolean not null,
    "retentionStarted" boolean not null default false,
    "attemptedAt" timestamptz,
    "recordedAt" timestamptz,
    "completedAt" timestamptz
  )`.execute(db);
  await sql`create index idx_index_withdrawal_wait on ${schema}."IndexWithdrawal" (tenant, "attemptedAt" nulls first)
    where "completedAt" is null`.execute(db);
  await sql`alter table ${schema}."IndexErasure" add column "retentionStarted" boolean not null default false`.execute(
    db,
  );
  await sql`create index idx_index_withdrawal_retention on ${schema}."IndexWithdrawal" (tenant, authority)
    where "completedAt" is null and not "retentionStarted"`.execute(db);
  await sql`create index idx_index_erasure_retention on ${schema}."IndexErasure" ("documentId")
    where not "retentionStarted"`.execute(db);
  await sql`create table ${schema}."IndexRetentionHost" (
    host text primary key, tenant text not null, "expiresAt" timestamptz not null
  )`.execute(db);
  await sql`create index idx_index_retention_host on ${schema}."IndexRetentionHost" ("expiresAt")`.execute(
    db,
  );
  await sql`create table ${schema}."IndexRetentionHold" (
    host text not null references ${schema}."IndexRetentionHost"(host) on delete cascade,
    kind text not null check(kind in ('purge','storage')),
    subject text not null,
    "expiresAt" timestamptz not null,
    primary key(kind,subject,host)
  )`.execute(db);
  await sql`create index idx_index_retention_hold on ${schema}."IndexRetentionHold" (host,"expiresAt")`.execute(
    db,
  );
  await sql`create table ${schema}."IndexHostLease" (
    binding text not null references ${schema}."IndexDeployment"(binding) on delete cascade,
    host text not null,
    "expiresAt" timestamptz not null,
    primary key(binding,host)
  )`.execute(db);
  await sql`create index idx_index_host_expiry on ${schema}."IndexHostLease" ("expiresAt")`.execute(
    db,
  );
  await sql`create table ${schema}."IndexComparison" (
    generation text not null,
    alias text not null,
    "documentId" text not null,
    branch text not null,
    revision text not null default gen_random_uuid()::text,
    "queuedAt" timestamptz not null default clock_timestamp(),
    status text not null default 'pending' check (status in ('pending','waiting','different')),
    attempts int not null default 0,
    primary key (generation,alias,"documentId",branch)
  )`.execute(db);
  await sql`create index idx_index_comparison_work on ${schema}."IndexComparison" (generation,status,"queuedAt",revision)`.execute(
    db,
  );
  await sql`create unique index idx_index_comparison_revision on ${schema}."IndexComparison" (generation,revision)`.execute(
    db,
  );
  await sql`create index idx_index_comparison_purge on ${schema}."IndexComparison" ("documentId")`.execute(
    db,
  );
  await sql`create function ${schema}.queue_index_comparison() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    declare
      fresh boolean:=false;
    begin
      if not exists(select from "IndexCatalog" where status='building' and replaces is not null) then
        return null;
      end if;
      if TG_OP='UPDATE' and OLD.turn<>NEW.turn and OLD.revision=NEW.revision then
        return null;
      end if;
      if TG_TABLE_NAME='IndexInput' and TG_OP='UPDATE' then
        fresh:=OLD."changeNumber" is distinct from NEW."changeNumber";
      end if;
      insert into "IndexComparison" as debt (generation,alias,"documentId",branch)
        select distinct g.generation,src.alias,src."documentId",src.branch
        from (
          select OLD.generation,OLD.alias,OLD."documentId",OLD.branch where TG_OP<>'INSERT'
          union all select NEW.generation,NEW.alias,NEW."documentId",NEW.branch where TG_OP<>'DELETE'
        ) src
        join "IndexCatalog" g on (g.generation=src.generation or g.replaces=src.generation)
        where g.status='building' and g.replaces is not null
          and not exists (select from document_purges where "documentId"=src."documentId")
        order by 1,2,3,4
        on conflict (generation,alias,"documentId",branch) do update set
          revision=excluded.revision, "queuedAt"=excluded."queuedAt",status='pending',
          attempts=case when fresh then 0 else debt.attempts end;
      return null;
    end $fn$`.execute(db);
  for (const table of ["IndexInput", "IndexCandidateInput"]) {
    await sql`create trigger queue_index_comparison after insert or update or delete on ${schema}.${sql.id(table)}
      for each row execute function ${schema}.queue_index_comparison()`.execute(
      db,
    );
  }
  await sql`create function ${schema}.compare_published_entries() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if not exists (select 1 from "IndexCatalog" where status='building' and replaces is not null) then
        return null;
      end if;
      insert into "IndexComparison" (generation,alias,"documentId",branch)
        select distinct g.generation,s.alias,s."documentId",s.branch
        from changed_entries e join "IndexInput" s on s.id=e.input
        join "IndexCatalog" g on (g.generation=s.generation or g.replaces=s.generation)
        where g.status='building' and g.replaces is not null and s.outcome<>'pending'
          and not exists(select from document_purges p where p."documentId"=s."documentId")
        order by 1,2,3,4
        on conflict (generation,alias,"documentId",branch) do update set
          revision=excluded.revision,"queuedAt"=excluded."queuedAt",status='pending';
      return null;
    end $fn$`.execute(db);
  for (const action of ["insert", "update", "delete"] as const) {
    const transition = action === "delete" ? sql`old` : sql`new`;
    await sql`create trigger ${sql.id("compare_entries_" + action)} after ${sql.raw(action)} on ${schema}."IndexEntry"
      referencing ${transition} table as changed_entries
      for each statement execute function ${schema}.compare_published_entries()`.execute(
      db,
    );
  }
  await sql`create trigger compare_entries_before_move after update on ${schema}."IndexEntry"
    referencing old table as changed_entries
    for each statement execute function ${schema}.compare_published_entries()`.execute(
    db,
  );
  await sql`create function ${schema}.purge_index_comparison() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      delete from "IndexComparison" where "documentId"=NEW."documentId";
      return null;
    end $fn$`.execute(db);
  await sql`create trigger purge_index_comparison after insert or update on ${schema}.document_purges
    for each row execute function ${schema}.purge_index_comparison()`.execute(
    db,
  );
}

export async function down(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`drop trigger if exists purge_index_comparison on ${schema}.document_purges`.execute(
    db,
  );
  for (const table of ["IndexInput", "IndexCandidateInput"]) {
    await sql`drop trigger if exists queue_index_comparison on ${schema}.${sql.id(table)}`.execute(
      db,
    );
  }
  for (const action of ["insert", "update", "delete", "before_move"]) {
    await sql`drop trigger if exists ${sql.id("compare_entries_" + action)} on ${schema}."IndexEntry"`.execute(
      db,
    );
  }
  await sql`drop function if exists ${schema}.compare_published_entries()`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.queue_index_comparison(), ${schema}.purge_index_comparison()`.execute(
    db,
  );
  await sql`drop index if exists ${schema}.idx_index_predecessor, ${schema}.idx_index_previous`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexRetentionHold",${schema}."IndexRetentionHost"`.execute(
    db,
  );
  await sql`alter table ${schema}."IndexErasure" drop column "retentionStarted"`.execute(
    db,
  );
  await sql`drop table if exists ${schema}."IndexWithdrawal", ${schema}."IndexComparison", ${schema}."IndexHostLease", ${schema}."IndexDeployment", ${schema}."IndexRestrictionSet"`.execute(
    db,
  );
  await sql`alter table ${schema}."IndexCatalog" drop column tenant, drop column incarnation, drop column replaces,
    drop column "predecessorAfter", drop column "feedsAfter", drop column "inspectAfter", drop column "inspectAt", drop column "retirementAt"`.execute(
    db,
  );
}
