import { describe, expect, expectTypeOf, it } from "vitest";
import {
  bindPackageIndex,
  bindPackageIndexPrograms,
  createIndexSelectorExecutor,
  defineDocumentModel,
  defineIndex,
  from,
  materialize,
  ph,
  sealIndexPlan,
  sealIndexSelectorProgram,
  type IndexHandle,
  type IndexKeyOf,
  type PackageIndexQuery,
} from "@powerhousedao/shared/definition";
import {
  evaluatePackageIndex,
  projectIndexSource,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/index";
import {
  Customer,
  Invoice,
  Line,
  doc,
  invoice,
  revenue,
  rows,
} from "./fixtures.js";

describe("declaration and admission checks", () => {
  it("rejects unsupported methods, injected nodes, unbound references and undeclared options", () => {
    const simple = { name: "bad", sources: { i: Invoice }, key: ["status"] };
    const declare = defineIndex as (options: unknown) => IndexHandle;
    const query = ({ db }: PackageIndexQuery<{ i: typeof Invoice }>) =>
      db.selectFrom("i").select("i.status");
    for (const option of [
      "unique",
      "orderBy",
      "limit",
      "fields",
      "source",
      "named",
    ]) {
      expect(() => declare({ ...simple, query, [option]: true })).toThrow();
    }
    const make = (operation: (builder: ReturnType<typeof query>) => unknown) =>
      declare({
        ...simple,
        query: (context: Parameters<typeof query>[0]) =>
          operation(query(context)),
      });
    for (const method of [
      "orderBy",
      "offset",
      "selectAll",
      "forUpdate",
      "$castTo",
      "$notNull",
      "withPlugin",
      "limit",
      "execute",
    ]) {
      expect(() => make((builder) => Reflect.get(builder, method))).toThrow();
    }
    expect(() =>
      make((builder) =>
        builder.where(() => ({
          expressionType: undefined,
          toOperationNode: () => ({
            kind: "RawNode",
            sqlFragments: ["SELECT 1"],
            parameters: [],
          }),
        })),
      ),
    ).toThrow();
    expect(() =>
      make((builder) => builder.where((eb) => eb.exists(eb.selectFrom("i")))),
    ).toThrow();
    let accessed = false;
    expect(() =>
      declare({
        ...simple,
        query,
        get kind() {
          accessed = true;
          return "ordered";
        },
      }),
    ).toThrow();
    expect(accessed).toBe(false);
    expect(() => declare({ ...simple, query, execution: null })).toThrow();
    expect(() =>
      declare({ ...simple, query: () => Promise.resolve(null) }),
    ).toThrow();
    expect(() => declare({ ...simple, query, key: ["bogus"] })).toThrow();
    expect(() =>
      declare({ ...simple, query, order: ["asc", "desc"] }),
    ).toThrow();
  });

  it("rejects re-signed plans with removed dependencies, altered bindings or invented operator versions", () => {
    for (const mutate of [
      (p: Record<string, unknown>) => {
        p.dependencies = [];
      },
      (p: Record<string, unknown>) => {
        p.include = {};
      },
      (p: Record<string, unknown>) => {
        p.scope = "local";
      },
      (p: Record<string, unknown>) => {
        p.requiresComplete = false;
      },
      (p: Record<string, unknown>) => {
        p.unrecognized = true;
      },
      (p: Record<string, unknown>) => {
        (p.query as { where: { version: number } }).where.version = 2;
      },
      (p: Record<string, unknown>) => {
        (p.query as { joins: { probes: unknown[] }[] }).joins[0].probes = [];
      },
    ]) {
      const { planDigest: _, ...definition } = structuredClone(revenue);
      mutate(definition);
      const tampered = sealIndexPlan(definition);
      expect(() =>
        validatePackageIndex(tampered, [Invoice, Customer]),
      ).toThrow();
    }
  });

  it("requires one complete grain and verifies the unit against the selected dimensions", () => {
    const query = () =>
      defineIndex({
        name: "multiplication",
        sources: { i: Invoice, l: Line },
        query: ({ db }) =>
          db
            .selectFrom("i")
            .innerJoin("l", "i.$id", "l.invoiceId")
            .select((eb) => eb.fn.sum("i.total").as("total")),
        key: [],
      });
    expect(query).toThrow();
    for (const unit of ["USD", "notACurrency"]) {
      expect(() =>
        defineIndex({
          name: "unit",
          sources: { i: Invoice },
          query: ({ db }) =>
            db
              .selectFrom("i")
              .select("currency")
              .select((eb) => eb.fn.sum("totalMinor").as("amount"))
              .groupBy("currency"),
          key: ["currency"],
          measures: { amount: { unit } },
        }),
      ).toThrow();
    }
    expect(() =>
      defineIndex({
        name: "uncorrelated",
        sources: { i: Invoice, l: Line },
        query: ({ db }) =>
          db
            .selectFrom("i")
            .where((eb) =>
              eb.exists(eb.selectFrom("l").where("l.active", "=", true)),
            )
            .select("i.status"),
        key: ["status"],
      }),
    ).toThrow();
  });

  it("checks unit provenance across renamed columns, grouped constants and contribution unions", () => {
    expect(() =>
      defineIndex({
        name: "wrongUnit",
        sources: {
          i: from(Invoice, ({ doc }) => ({
            amount: doc.state.global.totalMinor,
            currency: doc.state.global.status,
          })),
        },
        query: ({ db }) =>
          db
            .selectFrom("i")
            .select("i.currency")
            .select((eb) => eb.fn.sum("i.amount").as("total"))
            .groupBy("i.currency"),
        key: ["currency"],
        measures: { total: { unit: "currency" } },
      }),
    ).toThrow();
    expect(() =>
      defineIndex({
        name: "mixed",
        sources: { a: Invoice, b: Invoice },
        query: ({ db }) =>
          db
            .selectFrom(
              db
                .selectFrom("a")
                .select(["a.currency", "a.totalMinor"])
                .unionAll(
                  db
                    .selectFrom("b")
                    .select(["b.status as currency", "b.totalMinor"]),
                )
                .as("movement"),
            )
            .select("movement.currency")
            .select((eb) => eb.fn.sum("movement.totalMinor").as("total"))
            .groupBy("movement.currency"),
        key: ["currency"],
        measures: { total: { unit: "currency" } },
      }),
    ).toThrow();
    function fixed(certified: boolean) {
      return defineIndex({
        name: "fixed",
        sources: { i: Invoice },
        query: ({ db }) => {
          const source = db.selectFrom("i");
          return (certified ? source.where("i.currency", "=", "USD") : source)
            .select((eb) => [
              eb.val("USD").as("currency"),
              eb.fn.sum("i.totalMinor").as("total"),
            ])
            .groupBy((eb) => eb.val("USD"));
        },
        key: ["currency"],
        measures: { total: { unit: "currency" } },
      });
    }
    expect(() => fixed(false)).toThrow();
    expect(() => validatePackageIndex(fixed(true))).not.toThrow();
  });

  it("requires a safe probe before error-producing join predicates", () => {
    expect(() =>
      defineIndex({
        name: "badProbe",
        sources: { i: Invoice, c: Customer },
        query: ({ db }) =>
          db
            .selectFrom("i")
            .innerJoin("c", (join) =>
              join
                .on((eb) => eb(eb("i.ratio", "/", eb.ref("i.ratio")), ">", 0))
                .onRef("i.customerId", "=", "c.$id"),
            )
            .select("i.status"),
        key: ["status"],
      }),
    ).toThrow(/non-null correlation/);
  });

  it("rejects overlapping container roles and reused aliases across nested set boundaries", () => {
    expect(() =>
      defineIndex({
        name: "containers",
        sources: { i: Invoice, c: Customer },
        access: {
          scope: "drive",
          require: "read",
          sources: {
            i: { drive: "other" },
            c: { drive: "third", folder: "other" },
          },
        },
        query: ({ db }) =>
          db
            .selectFrom("i")
            .innerJoin("c", "c.$id", "i.customerId")
            .select("c.name"),
        key: ["name"],
      }),
    ).toThrow(/both drives and folders/);
    expect(() =>
      defineIndex({
        name: "nested",
        sources: { a: Customer, b: Customer },
        query: ({ db }) =>
          db
            .selectFrom("a")
            .select("a.name")
            .union(db.selectFrom("b").select("b.name"))
            .unionAll(db.selectFrom("a").select("a.name")),
        key: ["name"],
      }),
    ).toThrow(/separate source alias/);
  });

  it("does not evaluate unused source expressions", async () => {
    const typed = defineIndex({
      name: "filtered",
      sources: {
        i: from(Invoice, ({ doc, eb }) => ({
          risky: eb(doc.state.global.ratio, "/", doc.state.global.ratio),
          amount: doc.state.global.total,
        })),
      },
      query: ({ db }) => db.selectFrom("i").select("i.amount"),
      key: ["amount"],
    });
    expect(typed.dependencies[0].paths).toEqual([["state", "global", "total"]]);
    const input = await rows(typed, { i: [invoice("i", 0)] });
    expect(input.i[0].columns).toEqual({ amount: 0 });
    expect(evaluatePackageIndex(typed, input)).toEqual([
      { key: [0], documentId: "i", branch: "main" },
    ]);
  });

  it("pins computed enum signatures and executable revisions transitively", async () => {
    const risk = ph.enum("Risk", { values: ["LOW", "HIGHER"] });
    const model = defineDocumentModel({
      id: "test/risk",
      name: "RiskSource",
      version: 1,
      author: { name: "Powerhouse" },
      extension: "test",
      description: "",
      scopes: {
        global: {
          schema: ph.object("RiskSourceState", {
            fields: { score: ph.Int({ required: true }) },
          }),
          initialValue: { score: 0 },
        },
      },
    });
    const Risk = materialize(
      model.version({
        modules: [],
        indexes: ({ doc, index }) => ({
          byRisk: index
            .compute({
              key: [risk],
              revision: 1,
              inputs: { score: doc.state.global.score },
              select: ({ score }) => [score > 80 ? "HIGHER" : "LOW"],
            })
            .access({ audience: "finance" }),
        }),
      }),
    );
    const levels = defineIndex({
      name: "levels",
      sources: {
        risk: from(Risk.indexes.byRisk, (hit) => ({ level: hit.key[0] })),
      },
      query: ({ db }) => db.selectFrom("risk").select("risk.level"),
      key: ["level"],
    });
    expectTypeOf<IndexKeyOf<typeof levels>>().toEqualTypeOf<
      readonly ["LOW" | "HIGHER"]
    >();
    const program = sealIndexSelectorProgram({
      id: ["test/risk", 1, "byRisk", "select"],
      revision: 1,
      toolchain: "fixture",
      body: [
        "array",
        [
          [
            "if",
            [
              "binary",
              ">",
              ["get", ["slot", 0], ["literal", "score"]],
              ["literal", 80],
            ],
            ["literal", "HIGHER"],
            ["literal", "LOW"],
          ],
        ],
      ],
    });
    const checked = bindPackageIndexPrograms(
      bindPackageIndex("test/reports", levels),
      [program],
    );
    expect(checked.planDigest).not.toBe(levels.planDigest);
    expect(checked.packageName).toBe("test/reports");
    expect(checked.dependencies[0].audiences).toEqual(["finance"]);
    expect(checked.dependencies[0].index?.planDigest).not.toBe(
      levels.dependencies[0].index?.planDigest,
    );
    validatePackageIndex(checked);
    const selectorExecutor = createIndexSelectorExecutor([program]);
    const values = await Promise.all(
      [80, 81].map((score) =>
        projectIndexSource(checked, "risk", doc(String(score), { score }), {
          selectorExecutor,
        }),
      ),
    );
    expect(
      evaluatePackageIndex(checked, { risk: values.flat() }).map((h) => h.key),
    ).toEqual([["HIGHER"], ["LOW"]]);
    expect(() => bindPackageIndexPrograms(levels, [])).toThrow();
    expect(() =>
      bindPackageIndexPrograms(levels, [{ ...program, revision: 2 }]),
    ).toThrow();
    const changed = sealIndexSelectorProgram({
      id: program.id,
      revision: 1,
      toolchain: "fixture",
      body: ["array", [["literal", "LOW"]]],
    });
    expect(() => bindPackageIndexPrograms(checked, [changed])).toThrow();
    expect(() =>
      bindPackageIndexPrograms(levels, [program, changed]),
    ).toThrow();
  });
});
