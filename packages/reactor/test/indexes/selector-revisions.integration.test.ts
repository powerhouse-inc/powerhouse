import { bindIndexFlusher } from "../../src/indexes/durability.js";
import { PGlite } from "@electric-sql/pglite";
import {
  sealIndexSelectorProgram,
  type IndexSelectorProgram,
} from "document-model";
import { Kysely, PostgresDialect } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { Pool } from "pg";
import { expect, it } from "vitest";
import type { Database } from "../../src/core/types.js";
import { acceptIndexSelectorRevisions } from "../../src/indexes/selector-revisions.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../../src/storage/migrations/migrator.js";

function program(
  revision: number,
  threshold: number,
  toolchain = "compiler-1",
  name = "risk",
) {
  return sealIndexSelectorProgram({
    id: ["test/review", 1, name, "select"],
    revision,
    toolchain,
    body: [
      "array",
      [
        [
          "binary",
          ">",
          ["get", ["slot", 0], ["literal", "score"]],
          ["literal", threshold],
        ],
      ],
    ],
  });
}

it("does not advertise a committed selector approval if storage sync fails", async () => {
  const db = new Kysely<Database>({ dialect: new PGliteDialect(new PGlite()) });
  try {
    expect((await runMigrations(db)).success).toBe(true);
    const scoped = db.withSchema(REACTOR_SCHEMA);
    const install = () =>
      acceptIndexSelectorRevisions(scoped, "main", [program(1, 80)]);
    bindIndexFlusher(scoped, {
      async flush() {
        const history = await scoped
          .selectFrom("IndexSelectorRevision")
          .select("revision")
          .execute();
        expect(history).toHaveLength(1);
        throw new Error("storage offline");
      },
    });
    await expect(install()).rejects.toThrow("storage offline");
    await expect(install()).rejects.toThrow("storage offline");
  } finally {
    await db.destroy();
  }
});

it("retains approved artifacts across retirement, permits exact rollback and rejects an unapproved old target atomically", async () => {
  const database = new Kysely<Database>({
    dialect: new PGliteDialect(new PGlite()),
  });
  try {
    expect((await runMigrations(database, REACTOR_SCHEMA)).success).toBe(true);
    const db = database.withSchema(REACTOR_SCHEMA);
    const install = (...programs: IndexSelectorProgram[]) =>
      acceptIndexSelectorRevisions(db, "main", programs);
    const first = program(1, 80);
    const rebuilt = program(1, 80, "compiler-2");
    const next = program(3, 90);
    const rows = () =>
      db
        .selectFrom("IndexSelectorRevision")
        .selectAll()
        .where("tenant", "=", "main")
        .execute();
    await install(first);
    await install(rebuilt);
    await install();
    await install(next);
    await install(first);
    await install(rebuilt);
    const accepted = await rows();
    expect(accepted.map((row) => row.artifactDigest).sort()).toEqual(
      [first, rebuilt, next].map((item) => item.artifactDigest).sort(),
    );
    expect(JSON.stringify(accepted)).not.toContain("score");
    for (const forged of [
      program(1, 81),
      program(1, 80, "compiler-3"),
      program(2, 88),
      program(3, 92),
    ]) {
      await expect(
        install(program(1, 23, "compiler-1", "other"), forged),
      ).rejects.toMatchObject({ code: "PH-DM-INDEX-REVISION" });
    }
    expect(await rows()).toHaveLength(3);
    await acceptIndexSelectorRevisions(db, "unrelated", [program(1, 81)]);
    expect(await rows()).toHaveLength(3);
    const changed = { ...first, artifactDigest: rebuilt.artifactDigest };
    await expect(install(changed)).rejects.toMatchObject({
      code: "PH-DM-INDEX-CAPABILITY",
    });
    await db
      .updateTable("IndexSelectorRevision")
      .set({ identity: "changed" })
      .where("tenant", "=", "main")
      .execute();
    await expect(install(next)).rejects.toMatchObject({
      code: "PH-DM-INDEX-REVISION",
    });
  } finally {
    await database.destroy();
  }
});

const connectionString = process.env.REACTOR_TEST_PG_URL;
it.runIf(connectionString)(
  "serializes racing first approvals of one selector in PostgreSQL",
  async () => {
    const db = new Kysely<Database>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString, max: 3 }),
      }),
    });
    const schema = "test_selector_" + crypto.randomUUID().replaceAll("-", "");
    try {
      const migrated = await runMigrations(db, schema);
      expect(migrated.error).toBeUndefined();
      const scoped = db.withSchema(schema);
      const install = (item: IndexSelectorProgram) =>
        acceptIndexSelectorRevisions(scoped, "test", [item]);
      const a = program(1, 80),
        b = program(1, 81, "compiler-2");
      const results = await Promise.allSettled([install(a), install(b)]);
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        results.find((result) => result.status === "rejected"),
      ).toMatchObject({ reason: { code: "PH-DM-INDEX-REVISION" } });
      const accepted = results[0].status === "fulfilled" ? a : b;
      await Promise.all([install(accepted), install(accepted)]);
      expect(
        await scoped
          .selectFrom("IndexSelectorRevision")
          .select("artifactDigest")
          .execute(),
      ).toEqual([{ artifactDigest: accepted.artifactDigest }]);
    } finally {
      await db.schema.dropSchema(schema).ifExists().cascade().execute();
      await db.destroy();
    }
  },
);
