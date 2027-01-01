import { expect, expectTypeOf, it } from "vitest";
import {
  defineIndex,
  ph,
  type IndexHitOf,
} from "@powerhousedao/shared/definition";
import { evaluatePackageIndex } from "@powerhousedao/shared/definition/internal";
import { Invoice, Customer, invoice, customer, rows } from "./fixtures.js";

it("infers nullable comparison and arithmetic results from both operands", async () => {
  const deltas = defineIndex({
    name: "deltas",
    sources: { i: Invoice },
    query: ({ db }) =>
      db
        .selectFrom("i")
        .select((eb) => [
          eb("i.qty", ">", 0).as("positive"),
          eb("i.total", "-", eb.ref("i.qty")).as("delta"),
          eb("i.total", "+", 1).as("next"),
          eb("i.qty", "is", null).as("absent"),
          eb.or([eb("i.qty", ">", 0), eb("i.total", "=", 0)]).as("condition"),
          eb.and([eb("i.total", ">", 0), eb("i.total", "<", 2)]).as("between"),
          eb.not(eb("i.qty", "=", 5)).as("notFive"),
        ]),
    key: ["positive"],
    order: [{ nulls: "last" }],
  });
  expectTypeOf<IndexHitOf<typeof deltas>["key"]>().toEqualTypeOf<
    readonly [boolean | null]
  >();
  expectTypeOf<IndexHitOf<typeof deltas>["value"]>().toEqualTypeOf<{
    delta: number | null;
    next: number;
    absent: boolean;
    condition: boolean | null;
    between: boolean;
    notFive: boolean | null;
  }>();
  expect(
    evaluatePackageIndex(deltas, await rows(deltas, { i: [invoice("a", 2)] })),
  ).toEqual([
    {
      key: [null],
      documentId: "a",
      branch: "main",
      value: {
        delta: null,
        next: 3,
        absent: true,
        condition: null,
        between: false,
        notFive: null,
      },
    },
  ]);
  const sums = defineIndex({
    name: "deltasByCurrency",
    sources: { i: Invoice },
    query: ({ db }) =>
      db
        .selectFrom("i")
        .select("i.currency")
        .groupBy("i.currency")
        .select((eb) =>
          eb.fn.sum(eb("i.total", "-", eb.ref("i.qty"))).as("delta"),
        ),
    key: ["currency"],
  });
  expectTypeOf<IndexHitOf<typeof sums>["value"]>().toEqualTypeOf<{
    delta: string | null;
  }>();
  expect(
    evaluatePackageIndex(sums, await rows(sums, { i: [invoice("a", 2)] })),
  ).toEqual([{ key: ["USD"], value: { delta: null } }]);
});

it("carries the nullability of an outer join through a scalar function with or without a generic", async () => {
  const names = defineIndex({
    name: "byName",
    sources: { i: Invoice, c: Customer },
    query: ({ db }) =>
      db
        .selectFrom("i")
        .leftJoin("c", "c.$id", "i.customerId")
        .select((eb) => [
          eb.fn("lower", ["c.name"]).as("name"),
          eb.fn<string>("upper", ["c.country"]).as("country"),
          eb.fn("lower", ["i.currency"]).as("currency"),
          eb.fn("year", ["i.dueDate"]).as("year"),
          eb.fn("is_missing", ["i.qty"]).as("missing"),
        ]),
    key: ["name"],
    order: [{ nulls: "first" }],
  });
  expectTypeOf<IndexHitOf<typeof names>["key"]>().toEqualTypeOf<
    readonly [string | null]
  >();
  expectTypeOf<IndexHitOf<typeof names>["value"]>().toEqualTypeOf<{
    country: string | null;
    currency: string;
    year: number;
    missing: boolean;
  }>();
  const inputs = await rows(names, {
    i: [invoice("x", 2), invoice("y", 3, { customerId: "none" })],
    c: [customer("c", "Cam", "de")],
  });
  expect(evaluatePackageIndex(names, inputs)).toEqual([
    {
      key: [null],
      documentId: "y",
      branch: "main",
      value: { country: null, currency: "usd", year: 2024, missing: false },
    },
    {
      key: ["cam"],
      documentId: "x",
      branch: "main",
      value: { country: "DE", currency: "usd", year: 2024, missing: false },
    },
  ]);
});

it("omits the source identity for an ungrouped aggregate used inside a computation or only in having", async () => {
  const totals = defineIndex({
    name: "totals",
    sources: { i: Invoice },
    query: ({ db }) =>
      db
        .selectFrom("i")
        .select((eb) => [
          eb.fn.coalesce(eb.fn.max("i.total"), eb.val(0)).as("top"),
          eb.fn("lower", [eb.fn.min("i.currency")]).as("first"),
        ]),
    key: [],
  });
  expectTypeOf<keyof IndexHitOf<typeof totals>>().toEqualTypeOf<
    "key" | "value"
  >();
  expectTypeOf<IndexHitOf<typeof totals>["key"]>().toEqualTypeOf<readonly []>();
  expectTypeOf<IndexHitOf<typeof totals>["value"]>().toEqualTypeOf<{
    top: number;
    first: string | null;
  }>();
  expect(evaluatePackageIndex(totals, { i: [] })).toEqual([
    { key: [], value: { top: 0, first: null } },
  ]);
  const nonempty = defineIndex({
    name: "nonempty",
    sources: { i: Invoice },
    query: ({ db }) =>
      db
        .selectFrom("i")
        .select((eb) => eb.val("present").as("status"))
        .having((eb) => eb(eb.fn.countAll(), ">", 0)),
    key: [],
  });
  expectTypeOf<keyof IndexHitOf<typeof nonempty>>().toEqualTypeOf<
    "key" | "value"
  >();
  expectTypeOf<IndexHitOf<typeof nonempty>["key"]>().toEqualTypeOf<
    readonly []
  >();
  expectTypeOf<IndexHitOf<typeof nonempty>["value"]>().toEqualTypeOf<{
    status: string;
  }>();
  expect(
    evaluatePackageIndex(
      nonempty,
      await rows(nonempty, { i: [invoice("a", 1)] }),
    ),
  ).toEqual([{ key: [], value: { status: "present" } }]);
});

it("reports misplaced parameters at their declaration", () => {
  expect(() =>
    defineIndex({
      name: "compared",
      sources: { i: Invoice },
      parameters: { baseline: ph.Int() },
      query: ({ db, params }) =>
        db
          .selectFrom("i")
          .select((eb) => eb("i.total", "-", params.baseline).as("delta")),
      key: ["delta"],
    }),
  ).toThrow(/PH-DM-INDEX-INPUT.*parameters\/baseline.*on, where or having/);
});

it("binds missing scalar and list parameters as null in filters", async () => {
  const plan = defineIndex({
    name: "filtered",
    sources: { i: Invoice },
    parameters: {
      baseline: ph.Int(),
      labels: { list: ph.String(), maxItems: 2 },
      minimum: ph.Int({ required: true, defaultValue: 1 }),
    },
    query: ({ db, params }) =>
      db
        .selectFrom("i")
        .where("i.total", ">=", params.minimum)
        .where("i.status", "in", params.labels)
        .where((eb) => eb("i.total", ">", params.baseline))
        .select("i.total"),
    key: ["total"],
  });
  const input = await rows(plan, { i: [invoice("a", 3)] });
  for (const params of [
    {},
    { baseline: 1 },
    { labels: ["OPEN"] },
    { baseline: 1, labels: [null] },
  ])
    expect(evaluatePackageIndex(plan, input, { params })).toEqual([]);
  expect(
    evaluatePackageIndex(plan, input, {
      params: { baseline: 2, labels: [null, "OPEN"] },
    }),
  ).toEqual([{ key: [3], documentId: "a", branch: "main" }]);
});
