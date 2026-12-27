import { Kysely, sql } from "kysely";
import { PGlite } from "@electric-sql/pglite";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterEach, describe, expect, it } from "vitest";
import { runMigrations } from "../../../src/storage/migrations/migrator.js";

const SCHEMA = "last_polled_test";

describe("migration 033 last poll of a sync remote", () => {
  let base: Kysely<any>;

  afterEach(async () => {
    await base.destroy();
  });

  it("counts a remote stored before it as polled at the migration", async () => {
    base = new Kysely<any>({ dialect: new PGliteDialect(new PGlite()) });
    await runMigrations(base, SCHEMA, "032_create_migration_release");
    const db = base.withSchema(SCHEMA);
    await db
      .insertInto("sync_remotes")
      .values({
        name: "old",
        collection_id: "drive.main.d",
        channel_type: "polling",
        channel_id: "old",
        remote_name: "old",
        filter_branch: "main",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      })
      .execute();

    const { success, migrationsExecuted } = await runMigrations(base, SCHEMA);
    expect(success).toBe(true);
    expect(migrationsExecuted).toContain("033_add_sync_remote_last_polled_at");
    const row = await db
      .selectFrom("sync_remotes")
      .select(sql<number>`extract(epoch from now() - last_polled_at)`.as("age"))
      .executeTakeFirstOrThrow();
    expect(Number(row.age)).toBeLessThan(60);
  });
});
