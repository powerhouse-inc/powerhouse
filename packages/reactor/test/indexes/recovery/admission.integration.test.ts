import { PGlite } from "@electric-sql/pglite";
import { Kysely, sql } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Database } from "../../../src/core/types.js";
import { bindIndexFlusher } from "../../../src/indexes/durability.js";
import {
  admitIndexStore,
  isIndexStoreCurrent,
  measureIndexRecovery,
} from "../../../src/indexes/recovery/index.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../../../src/storage/migrations/migrator.js";
import { Journal } from "./authority.js";

let db: Kysely<Database>;
let journal: Journal;
beforeEach(async () => {
  const base = new Kysely<Database>({
    dialect: new PGliteDialect(new PGlite()),
  });
  expect((await runMigrations(base)).error).toBeUndefined();
  db = base.withSchema(REACTOR_SCHEMA);
  journal = new Journal();
  await journal.approve(db, 7);
});
afterEach(async () => {
  await db.destroy();
});
const open = () => admitIndexStore(db, "west", journal.policy);
const unavailable = { code: "INDEX_UNAVAILABLE" };

function interruptSync() {
  let interrupted = true;
  bindIndexFlusher(db, {
    flush: () =>
      interrupted
        ? Promise.reject(new Error("sync interrupted"))
        : Promise.resolve(),
  });
  return () => {
    interrupted = false;
  };
}

it("withholds admission when an origin or active writer could not be synced", async () => {
  const resume = interruptSync();
  await expect(admitIndexStore(db, "west")).rejects.toMatchObject(unavailable);
  await expect(open()).rejects.toMatchObject(unavailable);
  expect(journal.challenge).toBeUndefined();
  resume();
  const admitted = await open();
  expect(admitted.isCurrent()).toBe(true);
  await admitted.close();
});

it("withholds erasure confirmation during recovery until the restored tombstone is durable", async () => {
  const purge = { documentId: "erased", requestId: "request" };
  await db
    .insertInto("IndexExportStore")
    .values({ tenant: "west", providers: false, recovery: true })
    .execute();
  await db
    .insertInto("IndexErasureIntent")
    .values({
      ...purge,
      tenant: "west",
      preparedAt: new Date(),
      attemptedAt: null,
    })
    .execute();
  await db
    .insertInto("document_purges")
    .values({
      ...purge,
      ordinal: 1,
      removedRows: "{}",
      purgedAtUtc: new Date(),
    })
    .execute();
  await journal.approve(db, 8);
  const resume = interruptSync();
  await expect(open()).rejects.toMatchObject(unavailable);
  expect(journal.erasures).toEqual([]);
  resume();
  const admitted = await open();
  expect(journal.erasures).toEqual(["confirm erased request"]);
  await admitted.close();
});

it("forgets read cuts from an old writer only after a fenced rotation", async () => {
  const first = await open();
  await db
    .insertInto("IndexAdvance")
    .values({
      documentId: "book",
      branch: "main",
      scope: "auth",
      before: null,
      through: 2,
      writer: "980001",
    })
    .execute();
  await first.close();
  const continuous = await open();
  const history = () =>
    db.selectFrom("IndexAdvance").select("writer").execute();
  expect(await history()).toEqual([{ writer: "980001" }]);
  await continuous.close(false);
  const fresh = await open();
  expect(fresh.incarnation).not.toBe(continuous.incarnation);
  expect(await history()).toEqual([]);
  await fresh.close();
});

it("keeps a clean one-use continuity proof, rotates after a dirty stop and refuses unprotected re-entry", async () => {
  const first = await open();
  await first.close();
  expect(isIndexStoreCurrent(db)).toBe(false);
  await expect(admitIndexStore(db, "west")).rejects.toMatchObject(unavailable);
  await expect(
    admitIndexStore(db, "other", { mode: "nonrestorable", reset: true }),
  ).rejects.toMatchObject(unavailable);
  const next = await open();
  expect(next.incarnation).toBe(first.incarnation);
  expect(next.writer).not.toBe(first.writer);
  await next.close(false);
  const recovered = await open();
  expect(recovered.incarnation).not.toBe(first.incarnation);
  expect(recovered.isCurrent()).toBe(true);
  await recovered.close();
});

it("rejects an old journal, a gap in one decision stream, no drain and loss of authority during recovery", async () => {
  journal.latestDecision = 8;
  await expect(open()).rejects.toMatchObject(unavailable);
  await journal.approve(db, 8);
  journal.proof = {
    ...journal.proof!,
    decisions: {
      ...journal.proof!.decisions,
      permissions: { through: 7, proof: "older" },
    },
  };
  await expect(open()).rejects.toMatchObject(unavailable);
  await journal.approve(db, 8);
  journal.allowDrain = false;
  await expect(open()).rejects.toMatchObject(unavailable);
  journal.allowDrain = true;
  journal.restore = () => {
    journal.controller!.abort();
    return Promise.resolve();
  };
  await expect(open()).rejects.toMatchObject(unavailable);
  await expect(admitIndexStore(db, "west")).rejects.toMatchObject(unavailable);
  journal.restore = undefined;
  await (await open()).close();
});

it("measures every accepted record and permission over more than a page, and refuses stale data with valid external proofs", async () => {
  await sql`insert into reactor."DocumentPermission" ("documentId","userAddress",permission,"grantedBy")
    select 'doc-' || n, '0xdef', 'READ', '0xabc' from generate_series(1,300) as n`.execute(
    db,
  );
  const current = await measureIndexRecovery(db);
  expect(current.permissions).not.toEqual(journal.proof?.inventory.permissions);
  await expect(open()).rejects.toMatchObject(unavailable);
  await journal.approve(db, 9);
  await sql`update reactor."DocumentPermission" set permission='WRITE' where "documentId"='doc-99'`.execute(
    db,
  );
  await expect(open()).rejects.toMatchObject(unavailable);
  journal.restore = async (context) => {
    await context.restore(["doc-99"], async (trx) => {
      await sql`update reactor."DocumentPermission" set permission='READ' where "documentId"='doc-99'`.execute(
        trx,
      );
    });
  };
  await (await open()).close();
});

it("quarantines unconfirmed erasure intents even with an internally consistent inventory", async () => {
  await db.insertInto("IndexExportStore").values({ tenant: "west" }).execute();
  await db
    .insertInto("IndexErasureIntent")
    .values({
      tenant: "west",
      documentId: "sensitive",
      requestId: "request",
      preparedAt: null,
      attemptedAt: null,
    })
    .execute();
  await expect(open()).rejects.toMatchObject(unavailable);
  expect(
    (
      await db
        .selectFrom("IndexRecovery")
        .select("state")
        .executeTakeFirstOrThrow()
    ).state,
  ).toBe("recovering");
});

it("retains an interrupted commit until the journal approves a fresh incarnation", async () => {
  const first = await open();
  const pending = {
    tenant: "west",
    writer: first.writer,
    jobId: "held",
    reference: "commit",
  };
  await db.insertInto("IndexRecoveryWrite").values(pending).execute();
  await first.close();
  expect(journal.challenge).toBeUndefined();
  journal.allowAdmission = false;
  await expect(open()).rejects.toMatchObject(unavailable);
  expect(
    await db.selectFrom("IndexRecoveryWrite").selectAll().execute(),
  ).toEqual([pending]);
  journal.allowAdmission = true;
  const second = await open();
  expect(second.incarnation).not.toBe(first.incarnation);
  expect(
    await db.selectFrom("IndexRecoveryWrite").selectAll().execute(),
  ).toEqual([]);
  await second.close();
});

it("refuses stale keyframes or altered producer metadata even when document content agrees", async () => {
  const scope = {
    documentId: "subject",
    documentType: "test/assignment",
    scope: "global",
    branch: "main",
  };
  await db
    .insertInto("DocumentSnapshot")
    .values({
      ...scope,
      id: "row",
      content: { label: "current" },
      lastOperationIndex: 1,
      lastOperationHash: "current",
      metadata: null,
      identifiers: null,
      slug: null,
      name: null,
      deletedAt: null,
    })
    .execute();
  await journal.approve(db, 8);
  await db
    .updateTable("DocumentSnapshot")
    .set({
      metadata: { indexSource: { verified: true, producer: 2, executed: 2 } },
    })
    .execute();
  await expect(open()).rejects.toMatchObject(unavailable);
  await db.updateTable("DocumentSnapshot").set({ metadata: null }).execute();
  await db
    .insertInto("Keyframe")
    .values({ ...scope, revision: 1, document: { label: "older" } })
    .execute();
  await expect(open()).rejects.toMatchObject(unavailable);
  journal.restore = (context) =>
    context.restore([scope.documentId], async (trx) => {
      await trx
        .deleteFrom("Keyframe")
        .where("documentId", "=", scope.documentId)
        .execute();
    });
  await (await open()).close();
});
