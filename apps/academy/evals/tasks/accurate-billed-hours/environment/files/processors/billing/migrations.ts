import type { IRelationalDb } from "@powerhousedao/shared/processors";

export interface DB {
  billable_entries: {
    document_id: string;
    entry_id: string;
    minutes: number;
  };
}

export async function up(db: IRelationalDb<DB>) {
  await db.schema
    .createTable("billable_entries")
    .addColumn("document_id", "text", (col) => col.notNull())
    .addColumn("entry_id", "text", (col) => col.notNull())
    .addColumn("minutes", "integer", (col) => col.notNull())
    .addPrimaryKeyConstraint("billable_entries_pk", ["document_id", "entry_id"])
    .ifNotExists()
    .execute();
}
