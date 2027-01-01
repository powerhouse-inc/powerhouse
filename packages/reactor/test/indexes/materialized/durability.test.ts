import type { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../../../src/core/types.js";
import {
  hasCandidateWork,
  compareCandidateBatch,
  compareCandidateInputs,
  advanceCandidatePurges,
  advanceCandidateRetirements,
} from "../../../src/indexes/materialized/index.js";
import { createTestOperationStorePostgres, deferred } from "../../factories.js";
import { seedTombstone } from "../../purge/helpers.js";
import { alternate, direct, install, root, target } from "./fixture.js";

let db: Kysely<Database>;
let purge: (documentId: string, ordinal: number) => Promise<void>;
let cleanup: (() => Promise<void>) | undefined;

beforeEach(async () => {
  const setup = await createTestOperationStorePostgres();
  cleanup = setup.cleanup;
  db = setup.db.withTables<{ [Table in keyof Database]: Database[Table] }>();
  purge = (documentId, ordinal) => seedTombstone(setup.db, documentId, ordinal);
});
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

function queue() {
  return db
    .selectFrom("IndexCandidateInvalidation")
    .selectAll()
    .orderBy("probe")
    .orderBy("revision")
    .execute();
}
function watches() {
  return db
    .selectFrom("IndexCandidateWatch as w")
    .innerJoin("IndexCandidateProbe as p", "p.id", "w.probe")
    .innerJoin("IndexInput as i", "w.input", "i.id")
    .select([
      "w.observed",
      "w.positive",
      "p.revision",
      "p.branch",
      "p.targetId",
      "p.purging",
      "i.documentId",
    ])
    .orderBy("i.documentId")
    .execute();
}

describe("durable materialized candidates on PostgreSQL", () => {
  it("compares replaceable generation evidence independently of row IDs and revision counters", async () => {
    const serving = await install(db, alternate, "first");
    const shadow = await install(db, alternate, "second");
    const compare = (alias: string, documentId: string) =>
      db
        .transaction()
        .execute((trx) =>
          compareCandidateInputs(
            trx,
            "first",
            "second",
            alias,
            documentId,
            "main",
          ),
        );
    const a = root("a", "one"),
      b = target("b", "one");
    await serving.publish(a);
    expect(await compare("r", "a")).toBe("different");
    await shadow.publish(a);
    expect(await compare("r", "a")).toBe("equal");
    await serving.publish(b);
    expect(await compare("r", "a")).toBe("pending");
    await serving.drain();
    expect(await compare("r", "a")).toBe("different");
    await shadow.publish(b);
    await shadow.drain();
    await serving.publish(b);
    await serving.drain();
    expect(await compare("r", "a")).toBe("equal");
    expect(await compare("t", "b")).toBe("equal");
    const moved = await shadow.stage([target("b", "two")]);
    expect(await compare("t", "b")).toBe("pending");
    await moved();
    await shadow.drain();
    expect(await compare("r", "a")).toBe("different");
    expect(await compare("t", "b")).toBe("different");
    await shadow.publish(b);
    await shadow.drain();
    await db
      .updateTable("IndexCandidateWatch")
      .set({ member: "corrupt" })
      .where(
        "input",
        "in",
        db
          .selectFrom("IndexCandidateInput")
          .select("id")
          .where("generation", "=", "second"),
      )
      .execute();
    expect(await compare("r", "a")).toBe("different");
    await shadow.publish(a);
    expect(await compare("r", "a")).toBe("equal");
  });
  it("compares mixed branches, aliases, and repeated identities in request order", async () => {
    const serving = await install(db, alternate, "first");
    const shadow = await install(db, alternate, "second");
    const main = root("shared", "old");
    const feature = root("shared", "old", "feature");
    const other = target("shared", "unrelated");
    await serving.publish(main, feature, other);
    await shadow.publish(root("shared", "new"), feature, other);
    await shadow.stage([feature]);
    const a = { alias: "r", documentId: "shared", branch: "main" };
    const b = { ...a, branch: "feature" };
    const c = { ...a, alias: "t" };
    const absent = { ...a, documentId: "missing" };
    expect(await compareCandidateBatch(db, "first", "second", [])).toEqual([]);
    expect(
      await compareCandidateBatch(db, "first", "second", [
        b,
        a,
        c,
        a,
        absent,
        b,
      ]),
    ).toEqual([
      "pending",
      "different",
      "equal",
      "different",
      "equal",
      "pending",
    ]);
  });

  it("passes covered pending work and equivalent failed receipts but rejects lost candidate evidence", async () => {
    const serving = await install(db, direct, "first");
    const shadow = await install(db, direct, "second");
    const compare = () =>
      compareCandidateInputs(db, "first", "second", "r", "a", "main");
    const source = root("a", "one");
    const publishFirst = await serving.stage([source]);
    const publishSecond = await shadow.stage([source]);
    expect(await compare()).toBe("equal");
    await publishSecond();
    expect(await compare()).toBe("equal");
    await publishFirst();
    expect(await compare()).toBe("equal");
    const failed = { ...source, outcome: "failed" as const };
    await serving.publish(failed);
    expect(await compare()).toBe("different");
    await shadow.publish(failed);
    expect(await compare()).toBe("equal");
    await db
      .deleteFrom("IndexCandidateFence")
      .where("generation", "=", "first")
      .execute();
    expect(await compare()).toBe("different");
    await serving.publish(failed);
    expect(await compare()).toBe("equal");
    const repair = await serving.stage([source]);
    await shadow.publish(source);
    await db
      .deleteFrom("IndexCandidateInput")
      .where("generation", "=", "second")
      .execute();
    expect(await compare()).toBe("different");
    await shadow.publish(source);
    expect(await compare()).toBe("equal");
    await repair();
    const replace = await shadow.stage([source]);
    expect(await compare()).toBe("pending");
    await replace();
    await db.deleteFrom("IndexCandidateInput").execute();
    expect(await compare()).toBe("different");
  });

  it("releases unobserved direct probes when a target becomes empty, but keeps later misses", async () => {
    const { publish, drain } = await install(db, direct);
    const targetRow = target("customer", "customer");
    await publish(targetRow);
    await publish({ ...targetRow, outcome: "empty" });
    const probes = () =>
      db.selectFrom("IndexCandidateProbe").select("targetId").execute();
    expect(await probes()).toEqual([]);
    await publish(root("invoice", "customer"));
    await publish({ ...targetRow, outcome: "unknown" });
    await drain();
    expect(await probes()).toEqual([{ targetId: "customer" }]);
    expect(await watches()).toMatchObject([
      { positive: false, targetId: "customer" },
    ]);
    await publish(targetRow);
    await drain();
    expect(await watches()).toMatchObject([
      { positive: true, targetId: "customer" },
    ]);
  });

  it("rolls back both key movements, invalidates equal counters independently, and leaves other branches alone", async () => {
    const { publish, stage, query, drain } = await install(db, alternate);
    const a = root("1", "Acme"),
      b = root("2", "Beta"),
      draft = root("1", "Acme", "draft");
    const previous = target("customer", "Acme", 2);
    const neighbor = target("neighbor", "Beta", 3);
    const moved = target("customer", "Beta", 4);
    const other = target("customer", "Acme", 5, "draft");
    await publish(a, b, draft);
    await publish(previous, neighbor, other);
    const initial = await queue();
    expect(initial.map((row) => Number(row.revision))).toEqual([1, 1, 1]);
    expect(new Set(initial.map((row) => row.probe)).size).toBe(3);
    expect(await query([a, b, previous, neighbor])).toEqual([
      ["1", 2],
      ["2", 3],
    ]);
    await drain();
    const commit = await stage([moved]);
    await expect(
      commit(() => Promise.reject(new Error("power loss"))),
    ).rejects.toThrow("power loss");
    expect(await queue()).toEqual([]);
    expect(await query([a, b, moved, neighbor])).toEqual([
      ["1", null],
      ["2", 4],
      ["2", 3],
    ]);
    await commit();
    const changed = await queue();
    expect(changed).toHaveLength(2);
    expect(new Set(changed.map((row) => row.probe)).size).toBe(2);
    expect(new Set(changed.map((row) => Number(row.revision)))).toEqual(
      new Set([2]),
    );
    expect(new Set(changed.map((row) => row.queuedAt.getTime())).size).toBe(1);
    expect(await query([a, b, neighbor])).toEqual([
      ["1", null],
      ["2", 3],
    ]);
    expect(await query([draft, other], "draft")).toEqual([["1", 5]]);
    expect(await drain()).toBe(1);
    expect(await query([a, b, moved])).toEqual([
      ["1", null],
      ["2", 4],
    ]);
    const links = await watches();
    expect(links.filter((row) => row.branch === "draft")).toMatchObject([
      { positive: true, revision: "1", observed: "1" },
    ]);
    expect(links.filter((row) => row.branch === "main")).toMatchObject([
      { documentId: "1", positive: false, observed: "2" },
      { documentId: "2", positive: true, observed: "2" },
    ]);
  });

  it("serializes target insertion with a concurrent missing-target watch in both commit orders", async () => {
    const { stage, query, drain } = await install(db, direct);
    for (const first of ["root", "target"]) {
      const r = root("r-" + first, "t-" + first);
      const t = target("t-" + first, "code");
      const [begin, finish] = await Promise.all([
        stage([first === "root" ? r : t]),
        stage([first === "root" ? t : r]),
      ]);
      const entered = deferred(),
        release = deferred();
      const holding = begin(async () => {
        entered.resolve();
        await release.promise;
      });
      await entered.promise;
      const waiting = finish();
      release.resolve();
      await Promise.all([holding, waiting]);
      expect(await query([r, t])).toEqual([[r.documentId, 2]]);
      expect(await drain()).toBe(first === "root" ? 1 : 0);
      expect(
        (await watches()).find((row) => row.documentId === r.documentId),
      ).toMatchObject({ positive: true, observed: "1" });
    }
  });

  it("retains old watches plus an uncertainty fence on failure, then repairs without losing concurrent updates", async () => {
    const { publish, query, drain } = await install(db, direct);
    const original = root("r", "A"),
      rebound = root("r", "B");
    const a = target("A", "first", 6),
      b = target("B", "second", 7);
    await publish(original);
    expect(await watches()).toMatchObject([
      { targetId: "A", positive: false, observed: "0" },
    ]);
    await publish({ ...original, outcome: "failed" });
    expect(await watches()).toMatchObject([{ targetId: "A", positive: false }]);
    expect(
      await db.selectFrom("IndexCandidateFence").selectAll().execute(),
    ).toHaveLength(1);
    await publish(a, b);
    expect(await queue()).toHaveLength(1);
    await publish(rebound);
    expect(
      await db.selectFrom("IndexCandidateFence").selectAll().execute(),
    ).toEqual([]);
    await drain();
    expect(await watches()).toMatchObject([{ targetId: "B", positive: true }]);
    expect(await query([a, b, rebound])).toEqual([["r", 7]]);
    await publish({ ...b, outcome: "unknown" });
    await drain();
    expect(await watches()).toMatchObject([{ targetId: "B", positive: false }]);
    await publish(b);
    expect(await query([rebound, b])).toEqual([["r", 7]]);
    await drain();
    expect(await watches()).toMatchObject([{ targetId: "B", positive: true }]);
    expect(
      await db.selectFrom("IndexCandidateFence").selectAll().execute(),
    ).toEqual([]);
  });

  it("resumes an interrupted high fan-out, preserves each parent's progress, and pages purge cleanup", async () => {
    const { publish, tick, drain, query } = await install(db, direct);
    const roots = Array.from({ length: 1025 }, (_, n) => root("r-" + n, "A"));
    const a = target("A", "first", 6),
      b = target("B", "second", 7);
    await publish(...roots);
    await publish(a, b);
    let checks = 0;
    await expect(tick(() => ++checks < 3)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect((await queue())[0]).toMatchObject({
      afterInput: "",
      afterPosition: -1,
    });
    expect((await watches()).some((row) => row.positive)).toBe(false);
    expect(await tick()).toBe(true);
    expect((await watches()).filter((row) => row.positive)).toHaveLength(128);
    const paused = await queue();
    expect(paused[0].afterInput).not.toBe("");
    const rebound = root(roots[0].documentId, "B");
    await publish(rebound);
    await publish({ ...a, outcome: "empty" });
    expect((await queue()).map((row) => Number(row.revision))).toEqual([1, 2]);
    expect(await query([rebound, roots[1], b])).toEqual([
      ["r-1", null],
      ["r-0", 7],
    ]);
    await drain();
    expect((await watches()).filter((row) => row.positive)).toMatchObject([
      { targetId: "B", documentId: "r-0" },
    ]);
    await publish(a);
    await tick();
    await purge("A", 71);
    const debt = () =>
      db
        .selectFrom("IndexErasureProbe")
        .select("probe")
        .where("documentId", "=", "A")
        .execute();
    expect(await debt()).toHaveLength(1);
    expect((await watches()).filter((row) => row.purging)).toHaveLength(1024);
    expect(await hasCandidateWork(db, direct, "g1")).toBe(true);
    expect(await query([roots[2]])).toEqual([["r-2", null]]);
    await publish(root("late", "A"));
    expect(
      (await watches()).find((row) => row.documentId === "late"),
    ).toBeUndefined();
    expect(await advanceCandidatePurges(db)).toBe(true);
    expect((await watches()).filter((row) => row.purging)).toHaveLength(896);
    for (let remaining = 896; remaining > 0; remaining -= 128)
      expect(await advanceCandidatePurges(db)).toBe(true);
    expect(await advanceCandidatePurges(db)).toBe(false);
    expect(await debt()).toEqual([]);
    expect(await watches()).toMatchObject([
      { targetId: "B", documentId: "r-0", positive: true },
    ]);
    expect(await queue()).toEqual([]);
    await db
      .updateTable("IndexCatalog")
      .set({ status: "retired" })
      .where("generation", "=", "g1")
      .execute();
    expect(await watches()).toHaveLength(1);
    let pages = 0;
    while (await advanceCandidateRetirements(db, "g1"))
      if (++pages > 16) throw new Error("Retirement failed to drain");
    expect(pages).toBeGreaterThan(8);
    expect(await watches()).toEqual([]);
    expect(
      await db.selectFrom("IndexCandidateProbe").selectAll().execute(),
    ).toEqual([]);
  });

  it("pages retired invalidations before releasing their probes", async () => {
    const { publish } = await install(db, direct);
    const customers = Array.from({ length: 257 }, (_, i) =>
      target("t" + i, "Acme"),
    );
    await publish(
      ...customers.map((t) => root("invoice" + t.documentId, t.documentId)),
    );
    await publish(...customers);
    expect(await queue()).toHaveLength(257);
    await db
      .updateTable("IndexCatalog")
      .set({ status: "suspended" })
      .where("generation", "=", "g1")
      .execute();
    for (let page = 0; page < 5; page++)
      expect(await advanceCandidateRetirements(db, "g1")).toBe(true);
    expect(await queue()).toHaveLength(257);
    for (const count of [129, 1, 0]) {
      expect(await advanceCandidateRetirements(db, "g1")).toBe(true);
      expect(await queue()).toHaveLength(count);
    }
    for (const count of [129, 1, 0]) {
      expect(await advanceCandidateRetirements(db, "g1")).toBe(true);
      expect(
        await db.selectFrom("IndexCandidateProbe").select("id").execute(),
      ).toHaveLength(count);
    }
    expect(await advanceCandidateRetirements(db, "g1")).toBe(false);
    expect(
      await db.selectFrom("IndexInput").select("id").execute(),
    ).toHaveLength(514);
  });

  it("finishes older parents even when the same key changes before every page", async () => {
    const { publish, tick, drain } = await install(db, direct);
    const roots = Array.from({ length: 257 }, (_, i) => root("r-" + i, "busy"));
    await publish(...roots);
    const item = target("busy", "label");
    await publish(item);
    await tick();
    await publish({ ...item, priority: 3 });
    await tick();
    await publish({ ...item, priority: 4 });
    await tick();
    const work = await queue();
    expect(work.map((row) => Number(row.revision))).toEqual([2, 3]);
    expect(work.map((row) => row.afterPosition)).toEqual([-1, -1]);
    await drain();
    expect(
      (await watches()).every((row) => row.positive && row.observed === "3"),
    ).toBe(true);
  });

  it("uses independent evidence for missing links or pending changes without dropping authorized peers", async () => {
    const { publish, query, drain } = await install(db, alternate);
    const count = 4096;
    const buckets = 256;
    const roots = Array.from({ length: count }, (_, i) =>
      root(
        "r-" + String(i).padStart(6, "0"),
        "code-" + String(i % buckets).padStart(3, "0"),
      ),
    );
    const targets = Array.from({ length: 2 * buckets }, (_, i) =>
      target(
        "t-" + String(i).padStart(4, "0"),
        "code-" + String(i % buckets).padStart(3, "0"),
        i + 2,
      ),
    );
    for (let start = 0; start < roots.length; start += 1024)
      await publish(...roots.slice(start, start + 1024));
    await publish(...targets);
    await drain();
    expect(
      (await watches()).every(
        (row) => row.positive && row.observed === row.revision,
      ),
    ).toBe(true);
    const byCode = (collection: typeof targets) => {
      const values = new Map<string, number[]>();
      for (const row of collection) {
        const matches = values.get(row.label!) ?? [];
        matches.push(row.priority!);
        values.set(row.label!, matches);
      }
      return roots
        .slice()
        .sort((a, b) =>
          a.label === b.label
            ? a.documentId.localeCompare(b.documentId)
            : a.label!.localeCompare(b.label!),
        )
        .flatMap((r) =>
          (values.get(r.label!) ?? [null]).map((value) => [
            r.documentId,
            value,
          ]),
        );
    };
    const allowed = targets.filter((_, i) => i % 5 !== 1);
    const visible = [...roots, ...allowed].reverse();
    expect(await query(visible)).toEqual(byCode(allowed));
    await db
      .deleteFrom("IndexCandidateWatch")
      .where(
        "input",
        "in",
        db
          .selectFrom("IndexInput")
          .select("id")
          .where("documentId", "=", "r-000000"),
      )
      .execute();
    await db
      .updateTable("IndexCandidateTarget")
      .set({ member: "corrupt" })
      .where(
        "input",
        "in",
        db
          .selectFrom("IndexInput")
          .select("id")
          .where("documentId", "=", "t-0000"),
      )
      .execute();
    const moved = [{ ...allowed[0], label: "code-019" }, ...allowed.slice(1)];
    expect(await query([...roots, ...moved])).toEqual(byCode(moved));
    expect(
      await db.selectFrom("IndexCandidateProbe").select("id").execute(),
    ).toHaveLength(buckets);
    expect(
      await db.selectFrom("IndexCandidateTarget").select("input").execute(),
    ).toHaveLength(2 * buckets);
  });

  it("removes unused missing-target references on rebinding or purge and keeps a shared watch until its last owner leaves", async () => {
    const { publish } = await install(db, direct);
    const missing = () =>
      db
        .selectFrom("IndexCandidateProbe")
        .select("targetId")
        .orderBy("targetId")
        .execute();
    await publish(root("one", "X"), root("two", "X"), root("three", "Y"));
    expect(await missing()).toEqual([{ targetId: "X" }, { targetId: "Y" }]);
    await publish(root("three", "Z"));
    expect(await missing()).toEqual([{ targetId: "X" }, { targetId: "Z" }]);
    await purge("one", 42);
    expect(await missing()).toEqual([{ targetId: "X" }, { targetId: "Z" }]);
    await purge("two", 43);
    expect(await missing()).toEqual([{ targetId: "Z" }]);
    await purge("three", 44);
    expect(await missing()).toEqual([]);
  });

  it("removes one purged alternate member while preserving another visible member and prior misses", async () => {
    const { publish, drain, query } = await install(db, alternate);
    const a = root("a", "code"),
      b = root("b", "absent");
    const one = target("one", "code", 4),
      two = target("two", "code", 8);
    await publish(a, b, one, two);
    await purge("one", 51);
    expect(await query([a, b, two])).toEqual([
      ["b", null],
      ["a", 8],
    ]);
    expect(await queue()).toHaveLength(1);
    await drain();
    expect(await watches()).toMatchObject([
      { documentId: "a", positive: true },
      { documentId: "b", positive: false },
    ]);
    await purge("two", 52);
    await drain();
    expect(await watches()).toMatchObject([
      { documentId: "a", positive: false },
      { documentId: "b", positive: false },
    ]);
  });
});
