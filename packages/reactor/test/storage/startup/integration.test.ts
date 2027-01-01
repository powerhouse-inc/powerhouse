import { PGlite } from "@electric-sql/pglite";
import { Kysely, sql } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type { Database } from "../../../src/core/types.js";
import { HardenedPGliteDialect } from "../../../src/storage/kysely/pglite-dialect.js";
import { runMigrations } from "../../../src/storage/migrations/migrator.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function embeddedStore(onMigration?: () => void, hardened = false) {
  const pg = new PGlite();
  onTestFinished(async () => {
    if (!pg.closed) await pg.close();
  });
  const now = performance.now.bind(performance);
  let elapsed = 0;
  const turns: string[] = [];
  let stage = "";
  vi.spyOn(performance, "now").mockImplementation(() => now() + elapsed);
  vi.stubGlobal("scheduler", {
    yield: () => {
      turns.push(stage);
      if (stage === "migration") onMigration?.();
      return Promise.resolve();
    },
  });
  const db = new Kysely<Database>({
    dialect: hardened ? new HardenedPGliteDialect(pg) : new PGliteDialect(pg),
    log(event) {
      const statement = event.query.sql;
      if (statement.includes('create table "reactor"."IndexCatalog"')) {
        stage = "migration";
      } else if (statement.includes("from information_schema.tables")) {
        stage = "floor";
      } else if (statement.includes('from "reactor"."IndexWriterProtocol"')) {
        stage = "replay";
      } else if (statement.includes("after_boot")) {
        stage = "serving";
      } else {
        stage = "";
        return;
      }
      // Charge a deterministic slice of work to this statement alone.
      elapsed += 100;
    },
  });
  return { db, turns, pg };
}

it("yields in the index migration and during startup, then stops scheduling turns for ordinary queries", async () => {
  const { db, turns } = embeddedStore();
  const host = await new ReactorBuilder().withKysely(db).buildModule();
  try {
    expect(turns).toContain("migration");
    expect(turns[0]).toBe("floor");
    expect(turns).toContain("replay");
    const { rows } = await sql<{
      after_boot: number;
    }>`select 1 as after_boot`.execute(host.database);
    expect(rows).toEqual([{ after_boot: 1 }]);
    expect(turns).not.toContain("serving");
  } finally {
    await host.shutdown();
  }
});

it.each([false, true])(
  "keeps pending migrations atomic across a yield and resumes after rollback (hardened=%s)",
  async (hardened) => {
    let other: Kysely<Database> | undefined;
    let attempt: Promise<unknown> | undefined;
    let write: Promise<unknown> | undefined;
    const { db, turns, pg } = embeddedStore(() => {
      if (other && !attempt) {
        attempt = expect(
          other.transaction().execute(async (tx) => {
            await sql`insert into during_boot values (99)`.execute(tx);
          }),
        ).rejects.toThrow("one Kysely");
      }
      write ??= db.transaction().execute(async (tx) => {
        await sql`insert into during_boot values (17)`.execute(tx);
      });
    }, hardened);
    if (hardened)
      other = new Kysely<Database>({ dialect: new HardenedPGliteDialect(pg) });
    try {
      await sql`create table during_boot(value int)`.execute(db);
      const prior = await runMigrations(
        db,
        "reactor",
        "032_create_migration_release",
      );
      expect(prior.success).toBe(true);
      await sql`create table reactor."IndexWriterProtocol"(occupied integer)`.execute(
        db,
      );
      expect((await runMigrations(db)).success).toBe(false);
      expect(turns).toContain("migration");
      if (hardened) {
        expect(attempt).toBeDefined();
        await attempt;
      }
      expect(write).toBeDefined();
      await write;
      expect(
        (await sql`select value from during_boot`.execute(db)).rows,
      ).toEqual([{ value: 17 }]);
      const probe =
        await sql`select to_regclass('reactor."IndexCatalog"') as created`.execute(
          db,
        );
      expect(probe.rows).toEqual([{ created: null }]);
      await sql`drop table reactor."IndexWriterProtocol"`.execute(db);
      expect((await runMigrations(db)).success).toBe(true);
      expect((await runMigrations(db)).migrationsExecuted).toEqual([]);
    } finally {
      await other?.destroy();
      await db.destroy();
    }
  },
);
