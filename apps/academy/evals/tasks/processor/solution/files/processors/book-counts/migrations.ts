import type { IRelationalDb } from "@powerhousedao/reactor-browser";

export async function up(db: IRelationalDb<any>): Promise<void> {
  await db.schema
    .createTable("book_counts")
    .addColumn("drive_id", "varchar(255)", (col) => col.primaryKey())
    .addColumn("books", "integer", (col) => col.notNull())
    .ifNotExists()
    .execute();
  await db.schema
    .createTable("book_additions")
    .addColumn("document_id", "text", (col) => col.notNull())
    .addColumn("operation_id", "text", (col) => col.notNull())
    .addPrimaryKeyConstraint("book_addition_key", [
      "document_id",
      "operation_id",
    ])
    .ifNotExists()
    .execute();
}

export async function down(db: IRelationalDb<any>): Promise<void> {
  await db.schema.dropTable("book_additions").execute();
  await db.schema.dropTable("book_counts").execute();
}
