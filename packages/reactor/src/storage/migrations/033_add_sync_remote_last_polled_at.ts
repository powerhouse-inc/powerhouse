import type { Kysely } from "kysely";
import { sql } from "kysely";

/** Remotes stored before this count as polled now: their last poll is unknown. */
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("sync_remotes")
    .addColumn("last_polled_at", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`NOW()`),
    )
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("sync_remotes")
    .dropColumn("last_polled_at")
    .execute();
}
