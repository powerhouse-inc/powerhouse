import { sql, type Kysely } from "kysely";
import type { Database } from "../kysely/types.js";
import { indexSchema } from "./index-schema.js";

export async function up(db: Kysely<Database>) {
  const schema = indexSchema(db);
  await sql`create table ${schema}."IndexLocalPartition" (
   singleton boolean primary key default true check(singleton),
   owner text not null,
   retired boolean not null default false,
   epoch bigint not null check(epoch > 0)
 )`.execute(db);
}

export async function down(db: Kysely<Database>) {
  const schema = indexSchema(db);
  const partition =
    await sql`select 1 from ${schema}."IndexLocalPartition" limit 1`.execute(
      db,
    );
  if (partition.rows.length)
    throw new Error(
      "A device store must keep its local index ownership record.",
    );
  await sql`drop table ${schema}."IndexLocalPartition"`.execute(db);
}
