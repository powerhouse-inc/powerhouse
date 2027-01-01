import { describe, expect, expectTypeOf, it } from "vitest";
import { ph, type IndexHitOf } from "@powerhousedao/shared/definition";
import {
  defineIndex,
  evaluatePackageIndex,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/index";
import {
  MeasureAccumulator,
  measureField,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/aggregates";
import { Invoice, Line, invoice, line, rows } from "./fixtures.js";

describe("grouping and numeric result contracts", () => {
  it("reduces union inputs together and preserves arm identity for a union of groups", async () => {
    const together = defineIndex({
      name: "activity",
      sources: { invoice: Invoice, credit: Invoice },
      query: ({ db }) =>
        db
          .selectFrom(
            db
              .selectFrom("invoice")
              .select(["invoice.currency", "invoice.totalMinor"])
              .unionAll(
                db
                  .selectFrom("credit")
                  .select(["credit.currency", "credit.totalMinor"]),
              )
              .as("movement"),
          )
          .select("movement.currency")
          .select((eb) => eb.fn.sum("movement.totalMinor").as("total"))
          .groupBy("movement.currency"),
      key: ["currency"],
      measures: { total: { unit: "currency" } },
    });
    const separate = defineIndex({
      name: "separate",
      sources: { invoice: Invoice, credit: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("invoice")
          .select("invoice.currency")
          .select((eb) => eb.fn.sum("invoice.totalMinor").as("total"))
          .groupBy("invoice.currency")
          .unionAll(
            db
              .selectFrom("credit")
              .select("credit.currency")
              .select((eb) => eb.fn.sum("credit.totalMinor").as("total"))
              .groupBy("credit.currency"),
          ),
      key: ["currency"],
      measures: { total: { unit: "currency" } },
    });
    expectTypeOf<IndexHitOf<typeof separate>["arm"]>().toEqualTypeOf<0 | 1>();
    validatePackageIndex(JSON.parse(JSON.stringify(together)));
    const docs = { invoice: [invoice("a", 100)], credit: [invoice("b", 40)] };
    expect(evaluatePackageIndex(together, await rows(together, docs))).toEqual([
      { key: ["USD"], value: { total: "140" } },
    ]);
    const inputs = await rows(separate, docs);
    expect(evaluatePackageIndex(separate, inputs)).toEqual([
      { arm: 0, key: ["USD"], value: { total: "100" } },
      { arm: 1, key: ["USD"], value: { total: "40" } },
    ]);
    expect(evaluatePackageIndex(separate, { ...inputs, invoice: [] })).toEqual([
      { arm: 1, key: ["USD"], value: { total: "40" } },
    ]);
  });

  it.each([false, true])(
    "rejects an ambiguous having measure regardless of selection order (reversed %s)",
    (reversed) => {
      expect(() =>
        defineIndex({
          name: "averages",
          sources: { i: Invoice },
          query: ({ db }) =>
            db
              .selectFrom("i")
              .select("i.currency")
              .groupBy("i.currency")
              .select((eb) => {
                const fields = [
                  eb.fn.avg("i.total").as("rounded"),
                  eb.fn.avg("i.total").as("precise"),
                ];
                return reversed ? fields.reverse() : fields;
              })
              .having((eb) => eb(eb.fn.avg("i.total"), ">", 2)),
          key: ["currency"],
          measures: {
            rounded: { scale: 0, rounding: "halfEven" },
            precise: { scale: 2, rounding: "halfEven" },
          },
        }),
      ).toThrow(/having.*different output/i);
    },
  );

  it("deduplicates agreed measure inputs at each explicit grain", async () => {
    function report(
      measure: "invoice.totalMinor" | "line.amountMinor",
      grain: readonly string[],
      execution: "materialized" | "query",
    ) {
      return defineIndex({
        name: "byLines",
        sources: { invoice: Invoice, line: Line },
        grain,
        execution,
        query: ({ db }) =>
          db
            .selectFrom("invoice")
            .innerJoin("line", (join) =>
              join
                .onRef("line.invoiceId", "=", "invoice.$id")
                .onRef("line.currency", "=", "invoice.currency"),
            )
            .select("invoice.currency")
            .select((eb) => [
              eb.fn.sum(measure).as("total"),
              eb.fn.countAll().as("n"),
            ])
            .groupBy("invoice.currency"),
        key: ["currency"],
        measures: { total: { unit: "currency" } },
      });
    }
    for (const execution of ["materialized", "query"] as const) {
      const documents = {
        invoice: [invoice("i", 100)],
        line: [line("l1", 40, true), line("l2", 60, true)],
      };
      const invoiceGrain = report(
        "invoice.totalMinor",
        ["invoice.$id"],
        execution,
      );
      const lineGrain = report(
        "line.amountMinor",
        ["invoice.$id", "line.$id"],
        execution,
      );
      const conflicting = report(
        "line.amountMinor",
        ["invoice.$id"],
        execution,
      );
      expect(
        evaluatePackageIndex(invoiceGrain, await rows(invoiceGrain, documents)),
      ).toEqual([{ key: ["USD"], value: { total: "100", n: "1" } }]);
      const input = await rows(lineGrain, documents);
      expect(evaluatePackageIndex(lineGrain, input)).toEqual([
        { key: ["USD"], value: { total: "100", n: "2" } },
      ]);
      expect(
        evaluatePackageIndex(lineGrain, {
          ...input,
          line: input.line.slice(1),
        }),
      ).toEqual([{ key: ["USD"], value: { total: "60", n: "1" } }]);
      expect(() => evaluatePackageIndex(conflicting, input)).toThrow(
        expect.objectContaining({ code: "INDEX_EVALUATION_FAILED" }),
      );
    }
    expect(() => report("invoice.totalMinor", [], "query")).toThrow();
  });

  it("distinguishes null measures, empty ungrouped counts, facets and distinct counts", async () => {
    const counts = defineIndex({
      name: "counts",
      sources: { i: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .select((eb) => [
            eb.fn.countAll().as("rows"),
            eb.fn.count("i.qty").as("n"),
            eb.fn.min("i.total").as("minimum"),
            eb.fn.max("i.total").as("maximum"),
            eb.fn.count("i.total").distinct().as("distinct"),
            eb.fn.sum("i.total").as("sum"),
          ]),
      key: [],
    });
    expectTypeOf<IndexHitOf<typeof counts>["value"]>().toEqualTypeOf<{
      n: string;
      rows: string;
      minimum: number | null;
      maximum: number | null;
      distinct: string;
      sum: string | null;
    }>();
    expect(evaluatePackageIndex(counts, { i: [] })).toEqual([
      {
        key: [],
        value: {
          n: "0",
          rows: "0",
          minimum: null,
          maximum: null,
          distinct: "0",
          sum: null,
        },
      },
    ]);
    const input = await rows(counts, {
      i: [invoice("a", 10), invoice("b", 20, { qty: 1 }), invoice("c", 20)],
    });
    expect(evaluatePackageIndex(counts, input)).toEqual([
      {
        key: [],
        value: {
          n: "1",
          rows: "3",
          minimum: 10,
          maximum: 20,
          distinct: "2",
          sum: "50",
        },
      },
    ]);
    expect(
      evaluatePackageIndex(counts, { i: input.i.slice(1) })[0].value?.minimum,
    ).toBe(20);
  });

  it("merges disjoint count states beyond int32 and unions distinct tuples before finalizing", () => {
    for (const encoding of ["integerString", "int32"] as const) {
      const count = {
        fn: "count",
        distinct: false,
        field: measureField("count", undefined, false, { encoding }),
      } as const;
      let state = new MeasureAccumulator(count);
      expect(state.finish()).toBe(encoding === "integerString" ? "0" : 0);
      state.add(true);
      for (let bit = 0; bit < 31; bit++) {
        const combined = new MeasureAccumulator(count);
        combined.merge(state);
        combined.merge(state);
        state = combined;
      }
      if (encoding === "integerString")
        expect(state.finish()).toBe("2147483648");
      else
        expect(() => state.finish()).toThrow(
          expect.objectContaining({ code: "INDEX_OVERFLOW" }),
        );
    }
    const definition = {
      fn: "count",
      field: measureField("count", undefined, false),
      distinct: true,
    } as const;
    const first = new MeasureAccumulator(definition);
    const second = new MeasureAccumulator(definition);
    for (const key of [
      ["A", "1"],
      ["B", "1"],
    ])
      first.add(key);
    for (const key of [
      ["A", "1"],
      ["A", "2"],
    ])
      second.add(key);
    first.merge(second);
    expect(first.finish()).toBe("3");
  });

  it("rounds exact binary sums once after combining partial accumulators", () => {
    const field = { type: "Float", codec: "float-v1", nullable: false };
    const input = {
      kind: "reference",
      alias: "i",
      path: ["ratio"],
      field,
    } as const;
    const aggregate = { fn: "sum", field, distinct: false, input } as const;
    const first = new MeasureAccumulator(aggregate);
    first.add(Number.MAX_VALUE);
    first.add(Number.MAX_VALUE);
    const second = new MeasureAccumulator(aggregate);
    second.add(-Number.MAX_VALUE);
    const combined = new MeasureAccumulator(aggregate);
    combined.merge(second);
    combined.merge(first);
    expect(combined.finish()).toBe(Number.MAX_VALUE);
    expect(() => first.finish()).toThrow(
      expect.objectContaining({ code: "INDEX_OVERFLOW" }),
    );
    const tiny = new MeasureAccumulator(aggregate);
    tiny.add(Number.MIN_VALUE);
    tiny.merge(combined);
    tiny.merge(second);
    expect(tiny.finish()).toBe(Number.MIN_VALUE);
  });

  it("applies a final integer limit once, before having, including for every permutation", async () => {
    const totals = defineIndex({
      name: "bounded",
      sources: { i: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .select((eb) => eb.fn.sum("i.total").as("total"))
          .having((eb) => eb(eb.fn.sum("i.total"), ">", 0)),
      key: [],
      measures: { total: { encoding: "int32" } },
    });
    expectTypeOf<IndexHitOf<typeof totals>["value"]>().toEqualTypeOf<{
      total: number | null;
    }>();
    const max = 2147483647;
    for (const values of [
      [max, 1, -1],
      [max, -1, 1],
      [1, max, -1],
      [1, -1, max],
      [-1, max, 1],
      [-1, 1, max],
    ]) {
      const input = await rows(totals, {
        i: values.map((x, i) => invoice(String(i), x)),
      });
      expect(evaluatePackageIndex(totals, input)).toEqual([
        { key: [], value: { total: max } },
      ]);
    }
    const overflow = await rows(totals, {
      i: [invoice("a", max), invoice("b", 1)],
    });
    expect(() => evaluatePackageIndex(totals, overflow)).toThrow(
      expect.objectContaining({ code: "INDEX_OVERFLOW" }),
    );
    expect(evaluatePackageIndex(totals, { i: [] })).toEqual([]);
  });

  it("omits failed measure inputs only in a partial report and creates no empty group", async () => {
    const totals = defineIndex({
      name: "adjusted",
      sources: { i: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .select("i.currency")
          .select((eb) => [
            eb.fn.sum(eb("i.total", "+", 1)).as("total"),
            eb.fn.countAll().as("n"),
          ])
          .groupBy("i.currency"),
      key: ["currency"],
    });
    const inputs = await rows(totals, {
      i: [
        invoice("a", 10),
        invoice("b", 2147483647),
        invoice("c", 2147483647, { currency: "EUR" }),
      ],
    });
    expect(() => evaluatePackageIndex(totals, inputs)).toThrow(
      expect.objectContaining({ code: "INDEX_INCOMPLETE" }),
    );
    const partial = evaluatePackageIndex(totals, inputs, {
      failOnProjectionError: false,
    });
    expect(partial.partial).toBe(true);
    expect([...partial]).toEqual([
      { key: ["USD"], value: { total: "11", n: "1" } },
    ]);
  });

  it("reports overflow in a finalized group expression even in partial mode", async () => {
    const next = defineIndex({
      name: "next",
      sources: { i: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .select("i.currency")
          .select((eb) => eb(eb.fn.max("i.total"), "+", 1).as("next"))
          .groupBy("i.currency"),
      key: ["currency"],
    });
    const inputs = await rows(next, {
      i: [invoice("a", 10, { currency: "EUR" }), invoice("b", 2147483647)],
    });
    expect(() =>
      evaluatePackageIndex(next, inputs, { failOnProjectionError: false }),
    ).toThrow(expect.objectContaining({ code: "INDEX_OVERFLOW" }));
    expect(evaluatePackageIndex(next, inputs, { prefix: ["EUR"] })).toEqual([
      { key: ["EUR"], value: { next: 11 } },
    ]);
  });

  it("uses exact binary accumulation and rounds averages only after combining all values", async () => {
    const stats = defineIndex({
      name: "stats",
      sources: { i: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .select((eb) => [
            eb.fn.sum("i.ratio").as("total"),
            eb.fn.avg("i.ratio").as("mean"),
            eb.fn.avg("i.total").as("half"),
          ]),
      key: [],
      result: { total: ph.Float(), mean: ph.Float() },
      measures: { half: { scale: 0, rounding: "halfEven" } },
    });
    expectTypeOf<IndexHitOf<typeof stats>["value"]>().toEqualTypeOf<{
      total: number | null;
      mean: number | null;
      half: string | null;
    }>();
    const input = await rows(stats, {
      i: [
        invoice("a", 1, { ratio: Number.MAX_VALUE }),
        invoice("b", 2, { ratio: 1 }),
        invoice("c", 4, { ratio: -Number.MAX_VALUE }),
        invoice("d", 3, { ratio: 0 }),
      ],
    });
    expect(evaluatePackageIndex(stats, input)).toEqual([
      { key: [], value: { total: 1, mean: 0.25, half: "2" } },
    ]);
    const tiny = await rows(stats, {
      i: [
        invoice("a", 1, { ratio: Number.MIN_VALUE }),
        invoice("b", 2, { ratio: 0 }),
      ],
    });
    expect(evaluatePackageIndex(stats, tiny)).toEqual([
      { key: [], value: { total: Number.MIN_VALUE, mean: 0, half: "2" } },
    ]);
  });

  it("evaluates having on the exact authorized total with ordered short circuits", async () => {
    function threshold(guard: boolean) {
      return defineIndex({
        name: "threshold",
        sources: { i: Invoice },
        query: ({ db }) => {
          let q = db
            .selectFrom("i")
            .select("i.currency")
            .select((eb) => eb.fn.sum("i.total").as("total"))
            .groupBy("i.currency");
          if (guard) q = q.having((eb) => eb(eb.fn.count("i.qty"), ">", 0));
          return q.having((eb) =>
            eb(
              eb.fn<string>("divide_decimal", [
                eb.fn.sum("i.total"),
                eb.fn.count("i.qty"),
                eb.val(18),
                eb.val(2),
                eb.val("halfEven"),
              ]),
              ">",
              "5.00",
            ),
          );
        },
        key: ["currency"],
      });
    }
    const query = threshold(false);
    const input = await rows(query, {
      i: [invoice("a", 10), invoice("b", 20, { qty: 1 })],
    });
    expect(evaluatePackageIndex(query, input)).toEqual([
      { key: ["USD"], value: { total: "30" } },
    ]);
    expect(() =>
      evaluatePackageIndex(query, { i: input.i.slice(0, 1) }),
    ).toThrow(expect.objectContaining({ code: "INDEX_EVALUATION_FAILED" }));
    expect(
      evaluatePackageIndex(threshold(true), { i: input.i.slice(0, 1) }),
    ).toEqual([]);
  });
});
