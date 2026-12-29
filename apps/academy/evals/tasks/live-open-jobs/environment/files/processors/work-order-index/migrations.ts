import type { IRelationalDb } from "@powerhousedao/shared/processors";
import type { DB } from "./schema.js";

export async function up(db: IRelationalDb<DB>) {
  await db.schema
    .createTable("work_orders")
    .addColumn("document_id", "text", (c) => c.primaryKey())
    .addColumn("closed", "boolean", (c) => c.notNull())
    .ifNotExists()
    .execute();
}

export async function down(db: IRelationalDb<DB>) {
  await db.schema.dropTable("work_orders").execute();
}
