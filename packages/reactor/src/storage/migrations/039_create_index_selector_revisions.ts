import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema } from "./index-schema.js";

export async function up(db: Kysely<Database>): Promise<void> {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexSelectorRevision" (
    tenant text not null,
    "selectorId" text not null,
    identity text not null,
    revision bigint not null check (revision between 1 and 9007199254740991),
    "programDigest" text not null,
    "targetDigest" text not null,
    "toolchainDigest" text not null,
    "artifactDigest" text not null,
    primary key (tenant, "selectorId", revision, "targetDigest", "toolchainDigest")
  )`.execute(db);
}

export async function down(db: Kysely<Database>): Promise<void> {
  await sql`drop table if exists ${indexSchema(db)}."IndexSelectorRevision"`.execute(
    db,
  );
}
