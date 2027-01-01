import { runMigrations } from "@powerhousedao/reactor";
import { canonicalIndexJson, defineIndex, from } from "document-model";
import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { registerIndexSource } from "../src/processors/index-source.js";
import { runReactorDriveMigrations } from "../src/schema/migrations/migrator.js";
import { driveBackends, driveFixture } from "./utils/drive-harness.js";
import { folderPairs } from "./utils/folder-pairs.js";

describe.each(driveBackends)(
  "Drive index registration [%s]",
  (_name, openBackend) => {
    const { database } = driveFixture(openBackend);
    it("reinstalls a drive feed across a Reactor rollback without dropping processor data", async () => {
      const db = await database();
      const store = "index_store",
        nodes = "node_store";
      const previous = "036_create_index_history";
      const folder = sql.id(nodes, "DriveNode");
      const migrate = async (upTo?: string) => {
        const result = await runMigrations(db, store, upTo);
        expect(result.success, result.error?.message).toBe(true);
      };
      await migrate(previous);
      expect((await runReactorDriveMigrations(db, nodes)).success).toBe(true);
      await registerIndexSource(db, store, nodes);
      await sql`insert into ${folder}("driveId",id,kind,name,"requestedName")
      values ('drive','first','folder','First','First')`.execute(db);
      await sql`insert into ${sql.id(store, "IndexCatalog")}(generation,identity,digest,binding,plan,status)
      values ('g','folderPairs',${folderPairs.planDigest},'local',${canonicalIndexJson(folderPairs)},'active')`.execute(
        db,
      );
      for (const name of ["Second", "Third"]) {
        await migrate("037_create_index_candidates");
        await registerIndexSource(db, store, nodes);
        await sql`update ${folder} set name=${name} where id='first'`.execute(
          db,
        );
        const pending =
          await sql`select alias from ${sql.id(store, "IndexCandidateInput")}
        where generation='g' and pending`.execute(db);
        expect(pending.rows).toHaveLength(2);
        await migrate(previous);
        await sql`update ${folder} set "requestedName"=${name} where id='first'`.execute(
          db,
        );
        const current =
          await sql`select name,"requestedName" from ${folder} where id='first'`.execute(
            db,
          );
        expect(current.rows).toEqual([{ name, requestedName: name }]);
      }
      await migrate();
      await registerIndexSource(db, store, nodes);
      const status =
        await sql`select status from ${sql.id(store, "IndexCatalog")}
      where generation='g'`.execute(db);
      expect(status.rows).toEqual([{ status: "suspended" }]);
      await sql`insert into ${sql.id(store, "IndexCatalog")}(generation,identity,digest,binding,plan,status,tenant,incarnation)
      values ('replacement','folderPairs',${folderPairs.planDigest},'scoped',${canonicalIndexJson(folderPairs)},'active','local','current')`.execute(
        db,
      );
      await sql`update ${folder} set name='Current' where id='first'`.execute(
        db,
      );
      const active = await sql`select generation, count(*)::int as aliases
      from ${sql.id(store, "IndexCandidateInput")} where pending group by generation`.execute(
        db,
      );
      expect(active.rows).toEqual([{ generation: "replacement", aliases: 2 }]);
      await migrate(previous);
      const retained =
        await sql`select name from ${folder} where id='first'`.execute(db);
      expect(retained.rows).toEqual([{ name: "Current" }]);
    });

    it("installs one schema-qualified candidate feed across concurrent boots and captures changes transactionally", async () => {
      const db = await database();
      const store = "index_store",
        nodes = "node_store";
      expect((await runMigrations(db, store)).success).toBe(true);
      expect((await runReactorDriveMigrations(db, nodes)).success).toBe(true);
      await Promise.all([
        registerIndexSource(db, store, nodes),
        registerIndexSource(db, store, nodes),
      ]);
      const plan = defineIndex({
        name: "folders",
        execution: "materialized",
        access: { scope: "drive", require: "read" },
        sources: { f: from({ kind: "drive-folder", version: 1 }) },
        query: ({ db }) => db.selectFrom("f").select("f.nodeId"),
        key: ["nodeId"],
      });
      await sql`insert into ${sql.id(store, "IndexCatalog")}(generation,identity,digest,binding,plan,status)
      values ('g','folders',${plan.planDigest},'local',${canonicalIndexJson(plan)},'active')`.execute(
        db,
      );
      const owner = "drive";
      const table = sql.id(nodes, "DriveNode");
      const queued = async () =>
        (
          await sql<{
            revision: string;
            kind: string;
          }>`select revision,kind from ${sql.id(store, "IndexCandidateInput")}
      where "documentId"=${owner} and branch='main' and pending`.execute(db)
        ).rows;
      const insert = sql`insert into ${table}("driveId",id,kind,name,"requestedName") values
      (${owner},'a','folder','First','First'),(${owner},'b','folder','Second','Second')`;
      await expect(
        db.transaction().execute(async (trx) => {
          await insert.execute(trx);
          throw new Error("abort batch");
        }),
      ).rejects.toThrow("abort batch");
      expect(await queued()).toEqual([]);
      await insert.execute(db);
      const added = await queued();
      expect(added).toMatchObject([{ kind: "drive-folder" }]);
      await sql`update ${table} set "parentFolder"='a' where id='b'`.execute(
        db,
      );
      const moved = await queued();
      expect(moved[0].revision).not.toBe(added[0].revision);
      await sql`insert into ${sql.id(store, "document_purges")}("documentId",ordinal,"removedRows","purgedAtUtc","requestId")
      values (${owner},77,'{}',now(),'request-2')`.execute(db);
      await sql`delete from ${table} where "driveId"=${owner}`.execute(db);
      expect(await queued()).toEqual([]);
    });

    it.runIf(_name === "Postgres")(
      "fences initial routing while a pre-install drive transaction is still open",
      async () => {
        const db = await database();
        const store = "index_store",
          nodes = "node_store";
        expect((await runMigrations(db, store)).success).toBe(true);
        expect((await runReactorDriveMigrations(db, nodes)).success).toBe(true);
        await registerIndexSource(db, store, nodes);
        const route = sql`insert into ${sql.id(store, "IndexCatalog")}(generation,identity,digest,binding,plan,status)
      values ('g','folderPairs',${folderPairs.planDigest},'local',${canonicalIndexJson(folderPairs)},'building')`;
        await db.transaction().execute(async (writer) => {
          await sql`insert into ${sql.id(nodes, "DriveNode")}("driveId",id,kind,name,"requestedName")
        values ('drive','first','folder','First','First')`.execute(writer);
          await expect(
            db.transaction().execute(async (installer) => {
              await sql`set local lock_timeout='150ms'`.execute(installer);
              await route.execute(installer);
            }),
          ).rejects.toMatchObject({ code: "55P03" });
        });
        await route.execute(db);
        const rows =
          await sql`select alias from ${sql.id(store, "IndexCandidateRoute")} where "scanAfter" is null`.execute(
            db,
          );
        expect(rows.rows).toHaveLength(2);
      },
    );
  },
);
