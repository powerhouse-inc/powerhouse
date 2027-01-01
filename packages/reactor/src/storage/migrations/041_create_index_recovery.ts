import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema, hasIndexSource } from "./index-schema.js";

export async function up(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexRecovery" (
    tenant text primary key,
    store text not null,
    incarnation text not null,
    writer text not null,
    epoch bigint not null check (epoch > 0),
    through bigint not null check (through >= 0),
    state text not null check (state in ('recovering', 'active', 'closed')),
    challenge text,
    check ((state = 'closed') = (challenge is not null))
  )`.execute(db);
  await sql`create table ${schema}."IndexRecoveryWrite" (
    tenant text not null references ${schema}."IndexRecovery"(tenant),
    writer text not null,
    "jobId" text not null,
    reference text not null unique,
    primary key(tenant, writer, "jobId")
  )`.execute(db);
  await sql`alter table ${schema}."IndexBarrier" add column confirmed boolean not null default true`.execute(
    db,
  );
  if (await hasIndexSource(db))
    await sql`lock table ${schema}."DocumentSnapshot" in share mode`.execute(
      db,
    );
  await sql`lock table ${schema}."IndexCatalog" in share row exclusive mode`.execute(
    db,
  );
  await sql`update ${schema}."IndexCatalog" set status = 'suspended'
    where tenant = '' and status in ('active', 'building')`.execute(db);
  await sql`delete from ${schema}."IndexRoute" using ${schema}."IndexCatalog" as catalog
    where catalog.tenant = '' and "IndexRoute".generation = catalog.generation`.execute(
    db,
  );
  await sql`create function ${schema}.check_index_deployment_origin() returns trigger
    language plpgsql set search_path = pg_catalog, ${schema} as $fn$
    begin
      if tg_op = 'UPDATE' and not NEW.deployed and OLD.binding = NEW.binding
         and OLD.tenant = NEW.tenant and OLD.incarnation = NEW.incarnation
         and OLD.authority = NEW.authority then
        return NEW;
      end if;
      if exists (select from "IndexBarrierOrigin" where tenant=NEW.tenant and incarnation<>NEW.incarnation)
         or exists (select from "IndexRecovery" where tenant=NEW.tenant and
           (state<>'active' or incarnation<>NEW.incarnation)) then
        raise exception 'Index deployment is no longer current';
      end if;
      return NEW;
    end $fn$`.execute(db);
  await sql`create trigger index_deployment_origin before insert or update on ${schema}."IndexDeployment"
    for each row execute function ${schema}.check_index_deployment_origin()`.execute(
    db,
  );
}

export async function down(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  const protectedStore =
    await sql`select 1 from ${schema}."IndexRecovery" limit 1`.execute(db);
  if (protectedStore.rows.length)
    throw new Error("Recovery authority is required for this store.");
  await sql`drop trigger if exists index_deployment_origin on ${schema}."IndexDeployment"`.execute(
    db,
  );
  await sql`drop function if exists ${schema}.check_index_deployment_origin()`.execute(
    db,
  );
  await sql`alter table ${schema}."IndexBarrier" drop column confirmed`.execute(
    db,
  );
  await sql`drop table ${schema}."IndexRecoveryWrite", ${schema}."IndexRecovery"`.execute(
    db,
  );
}
