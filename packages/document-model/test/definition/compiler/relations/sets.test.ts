import { expect, expectTypeOf, it } from "vitest";
import {
  defineIndex,
  normalizeIndexQuery,
  type IndexHitOf,
} from "@powerhousedao/shared/definition";
import {
  evaluatePackageIndex,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/internal";
import { Invoice, invoice, rows } from "./fixtures.js";

it("applies Kysely distinct to the selected tuple without retaining a representative document", async () => {
  const currencies = defineIndex({
    name: "currencies",
    sources: { i: Invoice },
    query: ({ db }) => db.selectFrom("i").select("i.currency").distinct(),
    key: ["currency"],
  });
  validatePackageIndex(JSON.parse(JSON.stringify(currencies)));
  expectTypeOf<keyof IndexHitOf<typeof currencies>>().toEqualTypeOf<"key">();
  expectTypeOf<IndexHitOf<typeof currencies>["key"]>().toEqualTypeOf<
    readonly [string]
  >();
  const inputs = await rows(currencies, {
    i: [invoice("a", 1), invoice("b", 2), invoice("c", 3, { currency: "EUR" })],
  });
  expect(evaluatePackageIndex(currencies, inputs)).toEqual([
    { key: ["EUR"] },
    { key: ["USD"] },
  ]);
});

it.each(["query", "materialized"] as const)(
  "compares finalized groups as values across a union (%s)",
  async (execution) => {
    const counts = defineIndex({
      name: "counts",
      sources: { a: Invoice, b: Invoice, c: Invoice },
      execution,
      query: ({ db }) =>
        db
          .selectFrom("a")
          .select("a.currency")
          .groupBy("a.currency")
          .select((eb) => eb.fn.countAll().as("count"))
          .unionAll(
            db
              .selectFrom("b")
              .select("b.currency")
              .groupBy("b.currency")
              .select((eb) => eb.fn.countAll().as("count")),
          )
          .union(
            db
              .selectFrom("c")
              .select("c.currency")
              .groupBy("c.currency")
              .select((eb) => eb.fn.countAll().as("count")),
          ),
      key: ["currency", "count"],
    });
    validatePackageIndex(JSON.parse(JSON.stringify(counts)));
    expectTypeOf<keyof IndexHitOf<typeof counts>>().toEqualTypeOf<"key">();
    expectTypeOf<IndexHitOf<typeof counts>["key"]>().toEqualTypeOf<
      readonly [string, string]
    >();
    const inputs = await rows(counts, {
      a: [invoice("1", 1)],
      b: [invoice("2", 2)],
      c: [invoice("3", 3), invoice("4", 4)],
    });
    expect(evaluatePackageIndex(counts, inputs)).toEqual([
      { key: ["USD", "1"] },
      { key: ["USD", "2"] },
    ]);
    const filter = normalizeIndexQuery(counts, {
      prefix: ["USD"],
      range: { gte: "2" },
    });
    expect(evaluatePackageIndex(counts, inputs, filter)).toEqual([
      { key: ["USD", "2"] },
    ]);
  },
);

it("keeps the grouping rule for independent arms after a distinct union", () => {
  expect(() =>
    defineIndex({
      name: "invalid",
      sources: { a: Invoice, b: Invoice, c: Invoice },
      query: ({ db }) =>
        db
          .selectFrom("a")
          .select("a.currency")
          .select((eb) => eb.fn.countAll().as("n"))
          .groupBy("a.currency")
          .union(
            db
              .selectFrom("b")
              .select("b.currency")
              .select((eb) => eb.fn.countAll().as("n"))
              .groupBy("b.currency"),
          )
          .unionAll(
            db
              .selectFrom("c")
              .select("c.currency")
              .select((eb) => eb.fn.countAll().as("n"))
              .groupBy("c.currency"),
          ),
      key: ["currency", "n"],
    }),
  ).toThrow(/full group key/);
});
