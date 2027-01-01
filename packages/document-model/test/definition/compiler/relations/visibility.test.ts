import { describe, expect, expectTypeOf, it } from "vitest";
import {
  compareIndexHits,
  defineDocumentModel,
  defineIndex,
  from,
  indexHitPosition,
  indexHitRetentionBytes,
  materialize,
  normalizeIndexQuery,
  ph,
  type IndexArgsOf,
  type IndexSourceDocument,
} from "@powerhousedao/shared/definition";
import {
  evaluatePackageIndex,
  IndexCandidateProjection,
  indexCandidateObservations,
  indexCandidateTargets,
  projectIndexSource,
} from "@powerhousedao/shared/definition/internal";
import {
  Customer,
  Invoice,
  Line,
  customer,
  doc,
  invoice,
  line,
  rows,
} from "./fixtures.js";

describe("visibility and private identity", () => {
  it("resumes after one of several identical public hits across reordered inputs", async () => {
    const report = defineIndex({
      name: "allLines",
      sources: { invoice: Invoice, line: Line },
      query: ({ db }) =>
        db
          .selectFrom("invoice")
          .innerJoin("line", "invoice.$id", "line.invoiceId")
          .select("invoice.status"),
      key: ["status"],
    });
    const input = await rows(report, {
      invoice: [invoice("i", 100)],
      line: [line("b", 20, true), line("a", 40, true), line("c", 40, false)],
    });
    const previous = evaluatePackageIndex(report, input);
    const rebuilt = evaluatePackageIndex(report, {
      ...input,
      line: [...input.line].reverse(),
    });
    const remaining = rebuilt.filter(
      (hit) => compareIndexHits(report, hit, previous[0]) > 0,
    );
    expect(remaining).toHaveLength(2);
    expect(compareIndexHits(report, remaining[0], previous[1])).toBe(0);
    expect(compareIndexHits(report, remaining[1], previous[1])).toBeGreaterThan(
      0,
    );
    const position = indexHitPosition(previous[1]);
    expect(position.key).not.toBe(previous[1].key);
    expect(compareIndexHits(report, remaining[0], position)).toBe(0);
    expect(compareIndexHits(report, remaining[1], position)).toBeGreaterThan(0);
    expect(indexHitRetentionBytes(position)).toBeGreaterThan(64);
    expect(indexHitRetentionBytes(position)).toBe(
      indexHitRetentionBytes(previous[1]),
    );
    expect(indexHitRetentionBytes({ ...position })).toBe(0);
    expect(previous).toEqual(
      Array(3).fill({ documentId: "i", branch: "main", key: ["OPEN"] }),
    );
    expect(Reflect.ownKeys(previous[0]).sort()).toEqual([
      "branch",
      "documentId",
      "key",
    ]);
  });

  it("retains zero-valued position metadata without retaining the source key, item tuple or payload", () => {
    const hit = {
      key: ["a"],
      itemId: ["item", "sub"],
      documentId: "doc",
      branch: "main",
      arm: 0,
      score: 0,
      distance: 0,
      value: { payload: "large" },
    };
    const position = indexHitPosition(hit);
    hit.key[0] = "b";
    hit.itemId.pop();
    expect(position).toEqual({
      key: ["a"],
      itemId: ["item", "sub"],
      documentId: "doc",
      branch: "main",
      arm: 0,
      score: 0,
      distance: 0,
    });
    expect(indexHitRetentionBytes(position)).toBe(0);
  });

  it("preserves distinct upstream set entries when the result drops their keys", async () => {
    const context = defineDocumentModel({
      id: "test/set",
      name: "SetSource",
      version: 1,
      extension: "set",
      author: { name: "Powerhouse" },
      description: "",
      scopes: {
        global: {
          schema: ph.object("SetSourceState", {
            fields: {
              tags: ph.list(ph.String({ required: true }), { required: true }),
            },
          }),
          initialValue: { tags: [] },
        },
      },
    });
    const Root = materialize(
      context.version({
        modules: [],
        indexes: ({ doc, index }) => ({
          tags: index.each(doc.state.global.tags),
        }),
      }),
    );
    const tags = defineIndex({
      name: "tagged",
      sources: {
        root: from(Root.indexes.tags, (hit) => ({ tag: hit.key[0] })),
      },
      query: ({ db }) => db.selectFrom("root").select("root.$id as id"),
      key: ["id"],
      limits: { items: 3 },
    });
    await expect(
      projectIndexSource(
        tags,
        "root",
        doc("root", { tags: Array<string>(4).fill("red") }),
      ),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
    const input = await rows(tags, {
      root: [doc("root", { tags: ["red", "blue", "red"] })],
    });
    const hits = evaluatePackageIndex(tags, structuredClone(input));
    expect(hits).toEqual(
      Array(2).fill({ key: ["root"], documentId: "root", branch: "main" }),
    );
    expect(compareIndexHits(tags, hits[0], hits[1])).toBeLessThan(0);
    const remaining = evaluatePackageIndex(tags, { root: input.root.slice(1) });
    expect(compareIndexHits(tags, hits[1], remaining[0])).toBe(0);
  });

  it("uses materialized candidate pairs without carrying visibility decisions across reads", async () => {
    const report = defineIndex({
      name: "customers",
      sources: { i: Invoice, c: Customer, l: Line },
      execution: "materialized",
      cardinality: { l: "one" },
      parameters: { minimum: ph.Int({ required: true }) },
      query: ({ db, params }) =>
        db
          .selectFrom("i")
          .innerJoin("c", "c.$id", "i.customerId")
          .leftJoin("l", (join) =>
            join
              .onRef("l.invoiceId", "=", "i.$id")
              .on("l.amountMinor", ">", params.minimum),
          )
          .select(["c.name", "l.amountMinor"]),
      key: ["name"],
    });
    const input = await rows(report, {
      c: [customer("c", "Acme")],
      i: [invoice("i", 100)],
      l: [line("a", 60, true), line("b", 40, true)],
    });
    const candidates = new IndexCandidateProjection(report, input);
    const all = { params: { minimum: 0 } };
    expect(candidates.dependents("l", input.l[0])).toHaveLength(1);
    expect(() => evaluatePackageIndex(report, input, all, candidates)).toThrow(
      expect.objectContaining({ code: "INDEX_EVALUATION_FAILED" }),
    );
    expect(
      evaluatePackageIndex(report, { ...input, l: [] }, all, candidates)[0]
        .value,
    ).toEqual({ amountMinor: null });
    expect(
      evaluatePackageIndex(
        report,
        { ...input, l: [input.l[1]] },
        all,
        candidates,
      )[0].value,
    ).toEqual({ amountMinor: 40 });
    expect(
      evaluatePackageIndex(
        report,
        structuredClone(input),
        { params: { minimum: 50 } },
        candidates,
      )[0].value,
    ).toEqual({ amountMinor: 60 });
    expect(
      evaluatePackageIndex(report, { ...input, c: [] }, all, candidates),
    ).toEqual([]);
    const updated = await projectIndexSource(
      report,
      "l",
      line("a", 60, true, "other"),
    );
    expect(
      evaluatePackageIndex(report, { ...input, l: updated }, all, candidates),
    ).toEqual(evaluatePackageIndex(report, { ...input, l: updated }, all));
    expect(
      evaluatePackageIndex(report, { ...input, l: updated }, all)[0].value,
    ).toEqual({ amountMinor: null });
  });

  it("shares one ID watch across residual keys and checks their equality before counting combinations", async () => {
    const report = defineIndex({
      name: "matchingCustomer",
      sources: { r: Invoice, t: Customer },
      execution: "materialized",
      query: ({ db }) =>
        db
          .selectFrom("r")
          .innerJoin("t", (join) =>
            join
              .onRef("t.$id", "=", "r.customerId")
              .onRef("t.country", "=", "r.status"),
          )
          .select(["r.status", "t.name"]),
      key: ["status"],
      limits: { maxCombinations: 1 },
    });
    const input = await rows(report, {
      r: [
        invoice("r1", 1, { status: "DE" }),
        invoice("r2", 1, { status: "US" }),
        invoice("r3", 1, { status: "NL" }),
      ],
      t: [customer("c", "Acme", "NL")],
    });
    const links = Object.entries(input).flatMap(([alias, items]) =>
      items.flatMap((row) => indexCandidateObservations(report, alias, row)),
    );
    const [target] = indexCandidateTargets(report, "t", "c", "main");
    expect(links).toHaveLength(4);
    expect(links.every((link) => link.lookup === target.lookup)).toBe(true);
    const pairs = new IndexCandidateProjection(report, input, links);
    expect(pairs.dependents("t", input.t[0])).toHaveLength(3);
    expect(evaluatePackageIndex(report, input, {}, pairs)).toMatchObject([
      { key: ["NL"], documentId: "r3", value: { name: "Acme" } },
    ]);
    const changed = await projectIndexSource(
      report,
      "t",
      customer("c", "Acme", "US"),
    );
    expect(
      evaluatePackageIndex(report, { ...input, t: changed }, {}, pairs),
    ).toMatchObject([{ key: ["US"], documentId: "r2" }]);
    const altered = links.map((link) => ({ ...link, lookup: "outdated" }));
    expect(
      evaluatePackageIndex(
        report,
        input,
        {},
        new IndexCandidateProjection(report, input, altered),
      ),
    ).toEqual(evaluatePackageIndex(report, input));
  });

  it("distinguishes positive existence from absence for the default consistency", async () => {
    const plan = defineIndex({
      name: "hasLines",
      sources: { i: Invoice, l: Line },
      execution: "materialized",
      query: ({ db }) =>
        db
          .selectFrom("i")
          .where((eb) =>
            eb.exists(eb.selectFrom("l").whereRef("l.invoiceId", "=", "i.$id")),
          )
          .select("i.status"),
      key: ["status"],
    });
    expect(normalizeIndexQuery(plan).consistency).toBe("eventual");
    const input = await rows(plan, {
      i: [invoice("i", 0)],
      l: [line("a", 100, true)],
    });
    const pairs = new IndexCandidateProjection(plan, input);
    expect(evaluatePackageIndex(plan, input, {}, pairs)).toHaveLength(1);
    expect(evaluatePackageIndex(plan, { ...input, l: [] }, {}, pairs)).toEqual(
      [],
    );
  });

  it("checks required roots, restrictions, cancellation, and input limits even for countAll", async () => {
    const count = defineIndex({
      name: "count",
      sources: { c: Customer },
      query: ({ db }) =>
        db.selectFrom("c").select((eb) => eb.fn.countAll().as("n")),
      key: [],
    });
    const missing: IndexSourceDocument = {
      header: { branch: "main", id: "x" },
      state: { document: { version: 1 } },
    };
    await expect(projectIndexSource(count, "c", missing)).rejects.toThrow();
    const input = customer("a", "Acme");
    await expect(
      projectIndexSource(count, "c", input, {
        restrictions: [
          {
            documentType: "test/customer",
            version: 1,
            deny: [["state", "global"]],
          },
        ],
      }),
    ).rejects.toThrow(expect.objectContaining({ code: "PH-DM-INDEX-ACCESS" }));
    await expect(
      projectIndexSource(count, "c", input, { limits: { bytes: 4 } }),
    ).rejects.toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
    await expect(
      projectIndexSource(count, "c", input, { signal: AbortSignal.abort() }),
    ).rejects.toThrow();
    const getters = {
      get header(): never {
        throw new Error("must not invoke accessors");
      },
      state: input.state,
    };
    await expect(projectIndexSource(count, "c", getters)).rejects.toThrow(
      expect.objectContaining({ code: "PH-DM-INDEX-INPUT" }),
    );
  });

  it("preserves presence through the projected source before ordinary null normalization", async () => {
    const absent = defineIndex({
      name: "missing",
      sources: { i: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .where((eb) => eb.fn<boolean>("is_missing", ["i.qty"]))
          .select("i.status"),
      key: ["status"],
    });
    const input = await rows(absent, {
      i: [
        doc("missing", { status: "OPEN" }),
        invoice("null", 0),
        invoice("zero", 0, { qty: 0 }),
      ],
    });
    expect(
      evaluatePackageIndex(absent, structuredClone(input)).map(
        (hit) => hit.documentId,
      ),
    ).toEqual(["missing"]);
  });

  it.each(["select", "having"])(
    "refuses ungrouped presence in %s when absent and null group together",
    (stage) => {
      expect(() =>
        defineIndex({
          name: "ambiguousPresence",
          sources: { i: Invoice },
          query: ({ db }) => {
            const query = db
              .selectFrom("i")
              .groupBy("i.qty")
              .select("i.qty")
              .select((eb) => eb.fn.countAll().as("count"));
            return stage === "select"
              ? query.select((eb) =>
                  eb.fn<boolean>("is_missing", ["i.qty"]).as("absent"),
                )
              : query.having((eb) =>
                  eb.not(eb.fn<boolean>("is_missing", ["i.qty"])),
                );
          },
          key: ["qty"],
          order: [{ nulls: "first" }],
        }),
      ).toThrow(/PH-DM-INDEX-GRAIN.*is_missing/);
    },
  );

  it("groups by presence explicitly, independently of source order", async () => {
    const report = defineIndex({
      name: "byPresence",
      sources: { i: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .groupBy((eb) => eb.fn<boolean>("is_missing", ["i.qty"]))
          .select((eb) => [
            eb.fn<boolean>("is_missing", ["i.qty"]).as("absent"),
            eb.fn.countAll().as("count"),
          ])
          .having((eb) => eb.fn<boolean>("is_missing", ["i.qty"])),
      key: ["absent"],
    });
    for (const reversed of [false, true]) {
      const i = [
        doc(reversed ? "b" : "a", {}),
        invoice(reversed ? "a" : "b", 0),
      ];
      const input = await rows(report, { i: reversed ? i.reverse() : i });
      expect(evaluatePackageIndex(report, input)).toEqual([
        { key: [true], value: { count: "1" } },
      ]);
    }
  });

  it("short-circuits predicates in author order and reports omitted positive combinations", async () => {
    const report = (guardFirst: boolean) =>
      defineIndex({
        name: "guard",
        sources: { i: Invoice, c: Customer },
        query: ({ db }) => {
          const base = db
            .selectFrom("i")
            .innerJoin("c", "c.$id", "i.customerId");
          const ready = guardFirst ? base.where("i.ratio", "!=", 0) : base;
          const divided = ready.where((eb) =>
            eb(eb("i.ratio", "/", eb.ref("i.ratio")), ">", 0),
          );
          return (
            guardFirst ? divided : divided.where("i.ratio", "!=", 0)
          ).select("i.status");
        },
        key: ["status"],
      });
    const safe = report(true);
    const unsafe = report(false);
    const input = await rows(safe, {
      i: [invoice("valid", 2), invoice("invalid", 0)],
      c: [customer("c", "Acme")],
    });
    expect(safe.planDigest).not.toBe(unsafe.planDigest);
    expect(evaluatePackageIndex(safe, input)).toEqual([
      { documentId: "valid", branch: "main", key: ["OPEN"] },
    ]);
    const partial = evaluatePackageIndex(
      unsafe,
      input,
      normalizeIndexQuery(unsafe),
    );
    expect(partial.partial).toBe(true);
    expect(partial.map((hit) => hit.documentId)).toEqual(["valid"]);
    expect(() =>
      evaluatePackageIndex(unsafe, input, { failOnProjectionError: true }),
    ).toThrow(expect.objectContaining({ code: "INDEX_INCOMPLETE" }));
    expect(
      evaluatePackageIndex(
        unsafe,
        { ...input, c: [] },
        { failOnProjectionError: true },
      ),
    ).toEqual([]);
  });

  it("checks a standalone enum parameter against its bound source domain", async () => {
    const priority = ph.enum("Priority", { values: ["LOW", "HIGH"] });
    const context = defineDocumentModel({
      id: "test/priority",
      name: "PrioritySource",
      version: 1,
      extension: "priority",
      author: { name: "Powerhouse" },
      description: "",
      scopes: {
        global: {
          schema: ph.object("PrioritySourceState", {
            fields: { priority: ph.ref(priority, { required: true }) },
          }),
          initialValue: { priority: "LOW" },
        },
      },
    });
    const Root = materialize(context.version({ modules: [] }));
    const plan = defineIndex({
      name: "byPriority",
      sources: { root: Root },
      parameters: { state: priority },
      query: ({ db, params }) =>
        db
          .selectFrom("root")
          .where("root.priority", "=", params.state)
          .select("root.priority"),
      key: ["priority"],
    });
    expectTypeOf<IndexArgsOf<typeof plan>["params"]>().toEqualTypeOf<{
      state: "LOW" | "HIGH";
    }>();
    const input = await rows(plan, {
      root: [doc("a", { priority: "LOW" }), doc("b", { priority: "HIGH" })],
    });
    expect(
      evaluatePackageIndex(plan, input, { params: { state: "HIGH" } }).map(
        (h) => h.documentId,
      ),
    ).toEqual(["b"]);
    expect(() =>
      evaluatePackageIndex(plan, input, { params: { state: "MEDIUM" } }),
    ).toThrow(expect.objectContaining({ code: "INDEX_INVALID_QUERY" }));
  });
});
