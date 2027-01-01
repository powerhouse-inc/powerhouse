import {
  canonicalIndexJson,
  defineIndex,
  evaluatePackageIndex,
  externalFacts,
  from,
  indexDigest,
  operations,
  ph,
  type IndexContribution,
} from "document-model";
import { advanceCandidateFeeds } from "../../../src/indexes/materialized/feeds.js";
import { sql, type Kysely } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import type {
  Database,
  InProcessReactorClientModule,
} from "../../../src/core/types.js";
import { compareGenerationBatch } from "../../../src/indexes/comparison.js";
import {
  activate,
  installGeneration,
  scanBatch,
} from "../../../src/indexes/generations.js";
import {
  readIndexCandidates,
  compareCandidateInputs,
  advanceCandidateRetirements,
  advanceIndexCandidates,
  verifyCandidateInputs,
  requeueCandidateFeed,
} from "../../../src/indexes/materialized/index.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { createTestOperationStorePostgres } from "../../factories.js";
import {
  create,
  cut,
  fixture,
  permitted,
  policyFor,
  post,
  purge,
} from "../../index-history/fixture.js";
import { Assignment } from "../fixture.js";
import { install, root } from "./fixture.js";

const assignmentsByFolder = defineIndex({
  name: "assignmentsByFolder",
  execution: "materialized",
  access: { scope: "drive", require: "read", traversal: "descendants" },
  sources: {
    r: Assignment,
    folder: from({ kind: "drive-folder", version: 1 }),
  },
  query: ({ db }) =>
    db
      .selectFrom("r")
      .innerJoin("folder", "r.label", "folder.nodeId")
      .select("r.label"),
  key: ["label"],
});

const hoursByCode = defineIndex({
  name: "hoursByCode",
  execution: "materialized",
  sources: {
    r: Assignment,
    f: externalFacts({
      source: "external",
      adapter: "hours",
      version: 1,
      model: Assignment,
      purpose: "payroll",
      audience: "billing",
      fields: {
        hours: ph.Int({ required: true }),
        category: ph.String({ required: true }),
      },
    }),
  },
  query: ({ db }) =>
    db
      .selectFrom("r")
      .leftJoin("f", "r.label", "f.category")
      .select(["r.label", "f.hours"]),
  key: ["label"],
});

const updatesByCode = defineIndex({
  name: "updatesByCode",
  execution: "materialized",
  sources: {
    r: Assignment,
    e: operations({
      source: "operations",
      scope: "global",
      model: Assignment,
      events: { UPDATE_TASK: ["label", "priority"] },
      history: "effective",
      time: "timestampUtcMs",
      correction: "replay",
      membership: "current",
      purpose: "activity",
      audience: "staff",
    }),
  },
  query: ({ db }) =>
    db
      .selectFrom("r")
      .leftJoin("e", (join) =>
        join.onRef("r.label", "=", "e.label").on("e.priority", "<", 100),
      )
      .where("r.priority", "=", 100)
      .select(["r.label", "e.priority as matched"]),
  key: ["label"],
});

let host: InProcessReactorClientModule | undefined;
let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  await cleanup?.();
  host = undefined;
  cleanup = undefined;
});

async function store(): Promise<Kysely<Database>> {
  const setup = await createTestOperationStorePostgres();
  cleanup = setup.cleanup;
  return setup.db.withTables<{ [Table in keyof Database]: Database[Table] }>();
}

function membership(db: Kysely<Database>) {
  return db
    .selectFrom("IndexCandidateWatch as w")
    .innerJoin("IndexCandidateInput as i", "i.id", "w.input")
    .innerJoin("IndexCandidateProbe as p", "p.id", "w.probe")
    .select([
      "i.documentId",
      "i.branch",
      "w.positive",
      "w.observed",
      "p.revision",
    ])
    .orderBy("i.documentId")
    .execute();
}

describe("source-side membership for structural and historical candidates", () => {
  it.each(["before", "after"])(
    "leaves every alias held by a drive writer %s selection queued and advances other drives",
    async (stage) => {
      const db = await store();
      const pairs = defineIndex({
        name: "pairs",
        execution: "materialized",
        access: { scope: "drive", require: "read", traversal: "descendants" },
        sources: {
          parent: from({ kind: "drive-folder", version: 1 }),
          match: from({ kind: "drive-folder", version: 1 }),
        },
        query: ({ db }) =>
          db
            .selectFrom("parent")
            .innerJoin("match", "parent.nodeId", "match.nodeId")
            .select("parent.nodeId"),
        key: ["nodeId"],
      });
      const { plan, drain } = await install(db, pairs);
      await drain();
      const content = (id: string) => ({ nodes: [{ id, kind: "folder" }] });
      // Sixteen aliases fill the worker's page before the free drive.
      const busy = Array.from(
        { length: stage === "before" ? 8 : 1 },
        (_, n) => "busy" + n,
      );
      for (const drive of [...busy, "free"]) {
        const snapshot = {
          documentId: drive,
          branch: "main",
          documentType: "powerhouse/document-drive",
          lastOperationHash: "hash",
          lastOperationIndex: 1,
        };
        await db
          .insertInto("DocumentSnapshot")
          .values([
            {
              ...snapshot,
              id: drive + "-header",
              scope: "header",
              content: { id: drive },
            },
            {
              ...snapshot,
              id: drive + "-global",
              scope: "global",
              content: content(drive),
            },
          ])
          .execute();
      }
      const queued = () =>
        db
          .selectFrom("IndexCandidateInput")
          .select(["documentId", "alias"])
          .where("pending", "=", true)
          .orderBy("documentId")
          .orderBy("alias")
          .execute();
      expect(await queued()).toHaveLength((busy.length + 1) * 2);
      await db.transaction().execute(async (writer) => {
        let acquired = false;
        const holdDriveChanges = async () => {
          if (acquired) return;
          await writer
            .updateTable("DocumentSnapshot")
            .set({ content: { nodes: [] } })
            .where("scope", "=", "global")
            .where("documentId", "in", busy)
            .execute();
          acquired = true;
        };
        if (stage === "before") await holdDriveChanges();
        await db.connection().execute(async (worker) => {
          await sql`set lock_timeout = '1s'`.execute(worker);
          try {
            const step = () =>
              advanceCandidateFeeds(
                worker,
                plan,
                "g1",
                () => true,
                holdDriveChanges,
              );
            expect(await step()).toBe(true);
            expect(await queued()).toEqual(
              busy.flatMap((documentId) => [
                { documentId, alias: "match" },
                { documentId, alias: "parent" },
              ]),
            );
            expect(await step()).toBe(false);
          } finally {
            await sql`reset lock_timeout`.execute(worker);
          }
        });
      });
      await drain();
      expect(await queued()).toEqual([]);
      expect(await membership(db)).toMatchObject([
        { documentId: "free", positive: true },
      ]);
    },
    30000,
  );

  it("backfills existing drives and replaces branch-qualified folder keys on snapshot and relationship changes", async () => {
    const db = await store();
    const drive = "drive";
    const branch = "draft";
    const snapshot = {
      documentId: drive,
      branch,
      documentType: "powerhouse/document-drive",
      lastOperationHash: "hash",
      lastOperationIndex: 1,
    };
    const content = (id: string) => ({
      nodes: [
        { id, kind: "folder" },
        { id, kind: "folder" },
        { id: "file", kind: "file" },
      ],
    });
    await db
      .insertInto("DocumentSnapshot")
      .values([
        { ...snapshot, id: "header", scope: "header", content: { id: drive } },
        { ...snapshot, id: "global", scope: "global", content: content("one") },
      ])
      .execute();
    const { publish, drain } = await install(db, assignmentsByFolder);
    await publish(
      root("a", "one", branch),
      root("b", "two", branch),
      root("c", "one", "main"),
    );
    await drain();
    expect(await membership(db)).toMatchObject([
      { documentId: "a", positive: true },
      { documentId: "b", positive: false },
      { documentId: "c", positive: false },
    ]);
    const granted = async (folder: IndexContribution[]) => {
      const rows = {
        r: [
          { documentId: "a", branch, columns: { label: "one" } },
          { documentId: "b", branch, columns: { label: "two" } },
        ],
        folder,
      };
      const candidates = await readIndexCandidates(
        db,
        assignmentsByFolder,
        "g1",
        branch,
        rows,
      );
      return evaluatePackageIndex(
        assignmentsByFolder,
        rows,
        { branch },
        candidates,
      );
    };
    expect(await granted([])).toEqual([]);
    expect(
      await granted([
        { documentId: drive, branch, columns: { nodeId: "one" } },
      ]),
    ).toMatchObject([{ documentId: "a" }]);
    await db
      .updateTable("DocumentSnapshot")
      .set({ content: content("two") })
      .where("id", "=", "global")
      .execute();
    await drain();
    const replaced = await membership(db);
    expect(replaced).toMatchObject([
      { positive: false },
      { positive: true },
      { positive: false },
    ]);
    await db
      .insertInto("Document")
      .values([{ id: drive }, { id: "file" }])
      .execute();
    await db
      .insertInto("DocumentRelationship")
      .values({
        id: "edge",
        sourceId: drive,
        targetId: "file",
        relationshipType: "child",
      })
      .execute();
    await drain();
    const linked = await membership(db);
    expect(Number(linked[1].revision)).toBeGreaterThan(
      Number(replaced[1].revision),
    );
    await db
      .deleteFrom("DocumentRelationship")
      .where("id", "=", "edge")
      .execute();
    await drain();
    expect(Number((await membership(db))[1].revision)).toBeGreaterThan(
      Number(linked[1].revision),
    );
    await db
      .updateTable("DocumentSnapshot")
      .set({ isDeleted: true })
      .where("id", "=", "header")
      .execute();
    await drain();
    expect((await membership(db)).every((row) => !row.positive)).toBe(true);
    expect(
      await db
        .selectFrom("IndexInput")
        .select("id")
        .where("alias", "=", "folder")
        .execute(),
    ).toEqual([]);
  });

  it("compares the same structural owner across independent scans and waits for both branches of a change", async () => {
    const db = await store();
    const header = {
      documentId: "d",
      branch: "main",
      documentType: "powerhouse/document-drive",
      lastOperationHash: "hash",
      lastOperationIndex: 1,
    };
    await db
      .insertInto("DocumentSnapshot")
      .values([
        { ...header, id: "head", scope: "header", content: { id: "d" } },
        {
          ...header,
          id: "nodes",
          scope: "global",
          content: { nodes: [{ id: "alpha", kind: "folder" }] },
        },
      ])
      .execute();
    const first = await install(db, assignmentsByFolder, "first");
    const second = await install(db, assignmentsByFolder, "second");
    const compare = () =>
      compareCandidateInputs(db, "first", "second", "folder", "d", "main");
    await first.drain();
    expect(await compare()).toBe("different");
    await second.drain();
    expect(await compare()).toBe("equal");
    await db
      .updateTable("DocumentSnapshot")
      .where("id", "=", "nodes")
      .set({ content: { nodes: [{ id: "beta", kind: "folder" }] } })
      .execute();
    expect(await compare()).toBe("pending");
    await first.drain();
    expect(await compare()).toBe("pending");
    await second.drain();
    expect(await compare()).toBe("equal");
    await db
      .updateTable("IndexCandidateInput")
      .set({ receipt: "corrupt" })
      .where("generation", "=", "second")
      .execute();
    expect(await compare()).toBe("different");
    await db
      .updateTable("IndexCandidateRoute")
      .set({ scanAfter: null })
      .where("generation", "=", "second")
      .execute();
    await second.drain();
    expect(await compare()).toBe("equal");
  });

  it("repairs missing structural links from the drive and fences new feed writes against a swap", async () => {
    const db = await store();
    const source = {
      documentId: "d",
      branch: "main",
      documentType: "powerhouse/document-drive",
      lastOperationHash: "hash",
      lastOperationIndex: 1,
    };
    const content = (id: string) => ({ nodes: [{ id, kind: "folder" }] });
    await db
      .insertInto("DocumentSnapshot")
      .values([
        { ...source, id: "head", scope: "header", content: { id: "d" } },
        { ...source, id: "nodes", scope: "global", content: content("alpha") },
      ])
      .execute();
    const first = await install(db, assignmentsByFolder, "first");
    const { plan } = first;
    await first.drain();
    const { generation } = await installGeneration(db, plan, "first");
    const row = () =>
      db
        .selectFrom("IndexCatalog")
        .selectAll()
        .where("generation", "=", generation)
        .executeTakeFirstOrThrow();
    const feed = (id: string) =>
      db
        .selectFrom("IndexCandidateInput")
        .selectAll()
        .where("generation", "=", id)
        .where("alias", "=", "folder")
        .executeTakeFirstOrThrow();
    const drain = async (work: () => Promise<boolean>) => {
      for (let i = 0; i < 24; i++) if (!(await work())) return;
      throw new Error("Structural replacement did not converge");
    };
    const compare = () =>
      drain(async () =>
        compareGenerationBatch(db, plan, await row(), () => true),
      );
    const publish = () =>
      drain(() => advanceIndexCandidates(db, plan, generation, () => true));
    await drain(async () => scanBatch(db, plan, await row()));
    await publish();
    const old = await feed("first");
    const next = await feed(generation);
    expect(next.receipt).toEqual(old.receipt);
    const target = () =>
      db
        .selectFrom("IndexCandidateTarget")
        .select("member")
        .where("input", "=", next.id)
        .executeTakeFirstOrThrow();
    const member = await target();
    await db
      .deleteFrom("IndexCandidateTarget")
      .where("input", "=", next.id)
      .execute();
    await compare();
    expect(await feed("first")).toEqual(old);
    expect(await feed(generation)).toMatchObject({
      pending: true,
      receipt: null,
    });
    expect(await activate(db, plan, generation)).toBe(false);
    await publish();
    await compare();
    expect(await target()).toEqual(member);
    expect(await feed(generation)).toMatchObject({
      pending: false,
      receipt: old.receipt,
    });
    await db.transaction().execute(async (trx) => {
      await trx
        .updateTable("DocumentSnapshot")
        .set({ content: content("beta") })
        .where("id", "=", "nodes")
        .execute();
      for (const g of ["first", generation]) {
        await expect(
          db
            .selectFrom("IndexCatalog")
            .select("generation")
            .where("generation", "=", g)
            .forNoKeyUpdate()
            .noWait()
            .execute(),
        ).rejects.toMatchObject({ code: "55P03" });
      }
    });
    expect(await activate(db, plan, generation)).toBe(false);
    await first.drain();
    await publish();
    await compare();
    expect(await target()).not.toEqual(member);
    expect(await activate(db, plan, generation)).toBe(true);
  });

  it("rebuilds a missing fact membership even when its feed checksum has not changed", async () => {
    const db = await store();
    const generations = ["first", "second"] as const;
    const first = await install(db, hoursByCode, generations[0]);
    const second = await install(db, hoursByCode, generations[1]);
    const key = { alias: "f", documentId: "pay", branch: "main" };
    for (const generation of generations) {
      const cursor = await db
        .insertInto("IndexFactCursor")
        .values({
          generation,
          alias: key.alias,
          branch: key.branch,
          tenant: "tenant",
          origin: "origin",
          adapter: "hours",
          version: 1,
          revision: "adapter-1",
          incarnation: "origin-1",
          through: 1,
          receipt: "one",
          inventory: "one",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await db
        .insertInto("IndexFact")
        .values({
          cursor: cursor.id,
          documentId: key.documentId,
          factId: "entry",
          revision: 1,
          sequence: 1,
          fields: canonicalIndexJson({ hours: 7, category: "one" }),
        })
        .execute();
    }
    await first.drain();
    await second.drain();
    const verify = () =>
      verifyCandidateInputs(db, first.plan, generations, key);
    const copy = (generation: string) =>
      db
        .selectFrom("IndexCandidateInput")
        .selectAll()
        .where("generation", "=", generation)
        .executeTakeFirstOrThrow();
    const before = await copy("first");
    const damaged = await copy("second");
    expect((await verify()).generations).toEqual([]);
    await db
      .deleteFrom("IndexCandidateTarget")
      .where("input", "=", damaged.id)
      .execute();
    expect(await copy("second")).toEqual(damaged);
    const repair = await verify();
    expect(repair).toEqual({
      kind: "external",
      generations: ["second"],
      waiting: false,
    });
    await db.transaction().execute(async (trx) => {
      await trx
        .selectFrom("IndexCatalog")
        .select("generation")
        .orderBy("generation")
        .forShare()
        .execute();
      await requeueCandidateFeed(trx, key, "external", repair.generations);
    });
    await second.drain();
    expect((await copy("second")).receipt).toBe(damaged.receipt);
    expect((await verify()).generations).toEqual([]);
    expect(await copy("first")).toEqual(before);
  });

  it("falls back to authorized folder keys when a visible drive carries too many hidden links", async () => {
    const db = await store();
    const seed = {
      documentId: "drive",
      branch: "main",
      documentType: "powerhouse/document-drive",
      lastOperationHash: "hash",
      lastOperationIndex: 1,
    };
    const nodes = Array.from({ length: 301 }, (_, id) => ({
      kind: "folder",
      id: "n" + id,
    }));
    await db
      .insertInto("DocumentSnapshot")
      .values([
        { ...seed, id: "header", scope: "header", content: { id: "drive" } },
        { ...seed, id: "nodes", scope: "global", content: { nodes } },
      ])
      .execute();
    const { publish, drain } = await install(db, assignmentsByFolder);
    await publish(root("one", "n0"));
    await drain();
    const rows = {
      r: [{ documentId: "one", branch: "main", columns: { label: "n0" } }],
      folder: [
        { documentId: "drive", branch: "main", columns: { nodeId: "n0" } },
      ],
    };
    const graph = () =>
      readIndexCandidates(db, assignmentsByFolder, "g1", "main", rows);
    const large = await graph();
    expect(large).toBeUndefined();
    const result = evaluatePackageIndex(assignmentsByFolder, rows, {}, large);
    expect(result).toMatchObject([{ documentId: "one", key: ["n0"] }]);
    await db
      .updateTable("DocumentSnapshot")
      .set({ content: { nodes: nodes.slice(0, 1) } })
      .where("id", "=", "nodes")
      .execute();
    await drain();
    const small = await graph();
    expect(small).toBeDefined();
    expect(evaluatePackageIndex(assignmentsByFolder, rows, {}, small)).toEqual(
      result,
    );
  });

  it("retires one large synthetic owner in resumable pages without touching a serving peer", async () => {
    const db = await store();
    const seed = {
      documentId: "drive",
      branch: "main",
      documentType: "powerhouse/document-drive",
      lastOperationHash: "hash",
      lastOperationIndex: 1,
    };
    const nodes = Array.from({ length: 301 }, (_, id) => ({
      kind: "folder",
      id: "n" + id,
    }));
    await db
      .insertInto("DocumentSnapshot")
      .values([
        { ...seed, id: "header", scope: "header", content: { id: "drive" } },
        { ...seed, id: "nodes", scope: "global", content: { nodes } },
      ])
      .execute();
    const first = await install(db, assignmentsByFolder, "first");
    const serving = await install(db, assignmentsByFolder, "serving");
    const members = (generation: string) =>
      db
        .selectFrom("IndexCandidateTarget as t")
        .innerJoin("IndexCandidateInput as i", "t.input", "i.id")
        .select("t.member")
        .where("i.generation", "=", generation)
        .execute();
    await first.drain();
    await serving.drain();
    await expect(
      advanceCandidateRetirements(db, "serving"),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    await db
      .updateTable("IndexCatalog")
      .set({ status: "retired" })
      .where("generation", "=", "first")
      .execute();
    expect(
      await db.selectFrom("IndexCandidateRoute").select("generation").execute(),
    ).toEqual([{ generation: "serving" }]);
    expect(await members("first")).toHaveLength(301);
    await expect(
      db.transaction().execute(async (trx) => {
        await advanceCandidateRetirements(trx, "first");
        throw new Error("abort page");
      }),
    ).rejects.toThrow("abort page");
    expect(await members("first")).toHaveLength(301);
    for (const count of [173, 45, 0]) {
      expect(await advanceCandidateRetirements(db, "first")).toBe(true);
      expect(await members("first")).toHaveLength(count);
    }
    let pages = 0;
    while (await advanceCandidateRetirements(db, "first"))
      if (++pages > 3) throw new Error("Probe cleanup stalled");
    expect(pages).toBe(3);
    expect(await members("serving")).toHaveLength(301);
    expect(
      await db
        .selectFrom("IndexCandidateProbe")
        .select("id")
        .where("generation", "=", "first")
        .execute(),
    ).toEqual([]);
  });

  it("drains stable facts while the first full batch keeps changing", async () => {
    const db = await store();
    const { plan, drain } = await install(db, hoursByCode);
    const cursor = await db
      .insertInto("IndexFactCursor")
      .values({
        generation: "g1",
        alias: "f",
        branch: "main",
        tenant: "tenant",
        origin: "origin",
        adapter: "hours",
        version: 1,
        revision: "adapter-1",
        incarnation: "origin-1",
        through: 17,
        receipt: "one",
        inventory: "one",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const facts = Array.from({ length: 17 }, (_, i) => ({
      cursor: cursor.id,
      documentId: "pay-" + i,
      factId: "entry-" + i,
      revision: 1,
      sequence: i + 1,
      fields: canonicalIndexJson({ hours: 7, category: "one" }),
    }));
    const ongoing = facts.slice(0, -1);
    await db.insertInto("IndexFact").values(ongoing).execute();
    const last = facts.at(-1)!;
    await db.insertInto("IndexFact").values(last).execute();
    const pending = db
      .selectFrom("IndexCandidateInput")
      .where("generation", "=", "g1")
      .where("alias", "=", "f")
      .where("pending", "=", true)
      .select(["documentId", "queuedAt"])
      .orderBy("documentId");
    const before = await pending.execute();
    expect(before).toHaveLength(17);
    for (let i = 0; i < 3; i++) {
      let changed = false;
      await advanceCandidateFeeds(
        db,
        plan,
        "g1",
        () => true,
        async () => {
          if (changed) return;
          changed = true;
          await db
            .updateTable("IndexFact")
            .set({
              fields: canonicalIndexJson({ hours: 8 + i, category: "one" }),
              revision: 2 + i,
            })
            .where("cursor", "=", cursor.id)
            .where("documentId", "!=", last.documentId)
            .execute();
        },
      );
    }
    expect(await pending.execute()).toEqual(
      before.filter((item) => item.documentId !== last.documentId),
    );
    await drain();
    expect(await pending.execute()).toEqual([]);
  });

  it("updates fact membership once per changed inventory and retains the previous watch on malformed projection", async () => {
    const db = await store();
    const { publish, drain } = await install(db, hoursByCode);
    await publish(root("a", "one"), root("b", "two"));
    const cursor = await db
      .insertInto("IndexFactCursor")
      .values({
        generation: "g1",
        alias: "f",
        branch: "main",
        tenant: "tenant",
        origin: "origin",
        adapter: "hours",
        version: 1,
        revision: "adapter-1",
        incarnation: "origin-1",
        through: 1,
        receipt: "one",
        inventory: "one",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const fact = {
      cursor: cursor.id,
      documentId: "pay",
      factId: "entry",
      revision: 1,
      sequence: 1,
      fields: canonicalIndexJson({ hours: 7, category: "one" }),
    };
    await db.insertInto("IndexFact").values(fact).execute();
    await drain();
    const initial = await membership(db);
    expect(initial).toMatchObject([{ positive: true }, { positive: false }]);
    await db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("IndexFact")
        .where("cursor", "=", cursor.id)
        .execute();
      await trx.insertInto("IndexFact").values(fact).execute();
    });
    await drain();
    expect(await membership(db)).toEqual(initial);
    const rows = {
      r: [{ documentId: "a", branch: "main", columns: { label: "one" } }],
      f: [
        {
          documentId: "pay",
          branch: "main",
          itemId: indexDigest(["hours", 1, "pay", "main", "entry"]),
          columns: { category: "one", hours: 7 },
        },
      ],
    };
    const links = await readIndexCandidates(
      db,
      hoursByCode,
      "g1",
      "main",
      rows,
    );
    expect(
      evaluatePackageIndex(hoursByCode, rows, { cut }, links)[0].value,
    ).toEqual({ hours: 7 });
    expect(
      evaluatePackageIndex(hoursByCode, { ...rows, f: [] }, { cut }, links)[0]
        .value,
    ).toEqual({ hours: null });
    await db
      .updateTable("IndexFact")
      .set({ fields: "", revision: 2 })
      .where("cursor", "=", cursor.id)
      .execute();
    await drain();
    expect((await membership(db)).every((row) => !row.positive)).toBe(true);
    expect(
      await db.selectFrom("IndexCandidateFence").select("input").execute(),
    ).toHaveLength(1);
    await db
      .updateTable("IndexFact")
      .set({
        fields: canonicalIndexJson({ hours: 8, category: "two" }),
        revision: 3,
      })
      .where("cursor", "=", cursor.id)
      .execute();
    await drain();
    expect(await membership(db)).toMatchObject([
      { positive: false },
      { positive: true },
    ]);
    expect(
      await db.selectFrom("IndexCandidateFence").select("input").execute(),
    ).toHaveLength(0);
    await db
      .updateTable("IndexFact")
      .set({ documentId: "another" })
      .where("cursor", "=", cursor.id)
      .execute();
    await drain();
    const owners = () =>
      db
        .selectFrom("IndexCandidateTarget as t")
        .innerJoin("IndexCandidateInput as i", "t.input", "i.id")
        .select("i.documentId")
        .where("i.alias", "=", "f")
        .execute();
    expect(await owners()).toEqual([{ documentId: "another" }]);
    await db
      .deleteFrom("IndexFactCursor")
      .where("id", "=", cursor.id)
      .execute();
    await drain();
    expect(await owners()).toEqual([]);
    expect((await membership(db)).every((row) => !row.positive)).toBe(true);
    expect(
      await db
        .selectFrom("IndexInput")
        .select("id")
        .where("alias", "=", "f")
        .execute(),
    ).toEqual([]);
  });

  it("materializes a neutral operation stream and applies disclosure independently on every read", async () => {
    let allowed = false;
    const policy = policyFor([updatesByCode], {
      authorize: (request) => ({
        ...permitted(request),
        entitlement: allowed ? "allow" : "deny",
      }),
    });
    host = await fixture([updatesByCode], policy);
    const db = host.reactorModule!.database;
    const store = modelIndexStore(host.documentView)!;
    const r = await create(host),
      t = await create(host);
    await post(host, r, "category", 100);
    await post(host, t, "category", 7);
    await store.flush();
    const read = host.read;
    const hits = async () =>
      (await read.queryIndex(updatesByCode, { cut })).results.map(
        (row) => row.value.matched,
      );
    expect(await hits()).toEqual([null]);
    await store.flush();
    const targets = () =>
      db
        .selectFrom("IndexCandidateTarget as t")
        .innerJoin("IndexCandidateInput as i", "t.input", "i.id")
        .where("i.documentId", "=", t)
        .where("i.alias", "=", "e")
        .select(["t.member", "t.probe", "t.revision"])
        .execute();
    const present = await targets();
    expect(present).toHaveLength(1);
    allowed = true;
    expect(await hits()).toEqual([7]);
    await store.flush();
    expect(await targets()).toEqual(present);
    allowed = false;
    expect(await hits()).toEqual([null]);
    await store.flush();
    expect(await targets()).toEqual(present);
    await purge(host, t);
    await store.flush();
    expect(await targets()).toEqual([]);
    expect(
      await db
        .selectFrom("IndexInput")
        .select("id")
        .where("alias", "=", "e")
        .execute(),
    ).toEqual([]);
    expect(
      await db
        .selectFrom("IndexCandidateInput")
        .select("id")
        .where("source", "is", null)
        .execute(),
    ).toHaveLength(1);
  });
});
