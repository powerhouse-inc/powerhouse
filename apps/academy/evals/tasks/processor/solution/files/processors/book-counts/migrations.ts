import type { IRelationalDb } from "@powerhousedao/reactor-browser";

export async function up(db: IRelationalDb<any>): Promise<void> {
  await db.schema
    .createTable("book_counts")
    .addColumn("drive_id", "varchar(255)", (col) => col.primaryKey())
    .addColumn("books", "integer", (col) => col.notNull())
    .ifNotExists()
    .execute();
}

export async function down(db: IRelationalDb<any>): Promise<void> {
  await db.schema.dropTable("book_counts").execute();
}
