import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ph,
  type IndexArgsOf,
  type IndexHitOf,
  type IndexKeyOf,
} from "@powerhousedao/shared/definition";
import {
  defineIndex,
  evaluatePackageIndex,
  from,
  projectIndexSource,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/index";
import {
  Customer,
  Invoice,
  Line,
  customer,
  invoice,
  line,
  revenue,
  rows,
} from "./fixtures.js";

describe("package plans", () => {
  it("projects only the required columns and recomputes authorized totals", async () => {
    validatePackageIndex(JSON.parse(JSON.stringify(revenue)), [
      Invoice,
      Customer,
    ]);
    expect(Object.isFrozen(revenue)).toBe(true);
    expect(revenue.requiresComplete).toBe(true);
    expect(revenue.mode).toBe("group");
    expectTypeOf<IndexKeyOf<typeof revenue>>().toEqualTypeOf<
      readonly [string, string, string]
    >();
    expectTypeOf<IndexHitOf<typeof revenue>["value"]>().toEqualTypeOf<{
      totalMinor: string;
      invoices: string;
      averageMinor: string;
    }>();
    expectTypeOf<IndexArgsOf<typeof revenue>>().toMatchTypeOf<{
      driveId: string;
      folderId?: string;
    }>();
    const input = await rows(revenue, {
      invoice: [
        invoice("a", 100),
        invoice("b", 200),
        invoice("z", 700, { status: "CLOSED" }),
      ],
      customer: [customer("c", "Acme")],
    });
    expect(input.invoice[0].columns).toEqual({
      customerId: "c",
      currency: "USD",
      totalMinor: 100,
      status: "OPEN",
    });
    expect(evaluatePackageIndex(revenue, input)).toEqual([
      {
        key: ["c", "USD", "Acme"],
        value: { invoices: "2", totalMinor: "300", averageMinor: "150.00" },
      },
    ]);
    expect(
      evaluatePackageIndex(revenue, {
        ...input,
        invoice: input.invoice.slice(0, 1),
      }),
    ).toEqual([
      {
        key: ["c", "USD", "Acme"],
        value: { invoices: "1", totalMinor: "100", averageMinor: "100.00" },
      },
    ]);
    expect(evaluatePackageIndex(revenue, { ...input, customer: [] })).toEqual(
      [],
    );
  });

  it("preserves root identity, SQL null semantics and ON before outer fallback", async () => {
    const inOn = defineIndex({
      name: "activeLines",
      sources: { invoice: Invoice, line: Line },
      query: ({ db }) =>
        db
          .selectFrom("invoice")
          .leftJoin("line", (join) =>
            join
              .onRef("line.invoiceId", "=", "invoice.$id")
              .on("line.active", "=", true),
          )
          .select(["invoice.status", "line.amountMinor"]),
      key: ["status", "amountMinor"],
      order: ["asc", { nulls: "last" }],
    });
    const inWhere = defineIndex({
      name: "activeOnly",
      sources: { invoice: Invoice, line: Line },
      query: ({ db }) =>
        db
          .selectFrom("invoice")
          .leftJoin("line", "line.invoiceId", "invoice.$id")
          .where("line.active", "=", true)
          .select(["invoice.status", "line.amountMinor"]),
      key: ["status", "amountMinor"],
      order: ["asc", { nulls: "last" }],
    });
    expectTypeOf<IndexKeyOf<typeof inOn>>().toEqualTypeOf<
      readonly [string, number | null]
    >();
    const docs = {
      invoice: [invoice("i", 100)],
      line: [line("one", 40, false)],
    };
    const fallback = [{ key: ["OPEN", null], documentId: "i", branch: "main" }];
    expect(evaluatePackageIndex(inOn, await rows(inOn, docs))).toEqual(
      fallback,
    );
    expect(evaluatePackageIndex(inWhere, await rows(inWhere, docs))).toEqual(
      [],
    );
    const candidates = await rows(inOn, {
      ...docs,
      line: [line("two", 60, true), line("one", 60, true)],
    });
    const hit = { key: ["OPEN", 60], documentId: "i", branch: "main" };
    expect(evaluatePackageIndex(inOn, candidates)).toEqual([hit, hit]);
    expect(evaluatePackageIndex(inOn, { ...candidates, line: [] })).toEqual(
      fallback,
    );
  });

  it("applies parameters before reduction and distinguishes exact UTC instants", async () => {
    const due = defineIndex({
      name: "dueByCurrency",
      sources: { invoice: Invoice },
      parameters: {
        start: ph.Date({ required: true }),
        end: ph.Date({ required: true }),
      },
      query: ({ db, params }) =>
        db
          .selectFrom("invoice")
          .where("invoice.dueDate", ">=", params.start)
          .where("invoice.dueDate", "<", params.end)
          .select("invoice.currency")
          .select((eb) => eb.fn.sum("invoice.totalMinor").as("totalMinor"))
          .groupBy("invoice.currency"),
      key: ["currency"],
      measures: { totalMinor: { unit: "currency" } },
    });
    expectTypeOf<IndexArgsOf<typeof due>["params"]>().toEqualTypeOf<{
      start: string;
      end: string;
    }>();
    const input = await rows(due, {
      invoice: [
        invoice("a", 60, { dueDate: "2024-01-01T09:00:00.000000001Z" }),
        invoice("b", 40, { dueDate: "2024-01-01T09:00:00.000000002Z" }),
      ],
    });
    const params = {
      start: "2024-01-01T09:00:00Z",
      end: "2024-01-01T09:00:00.000000002Z",
    };
    expect(evaluatePackageIndex(due, input, { params })).toEqual([
      { key: ["USD"], value: { totalMinor: "60" } },
    ]);
    expect(
      evaluatePackageIndex(due, input, {
        params: { start: params.end, end: params.start },
      }),
    ).toEqual([]);
    expect(() => evaluatePackageIndex(due, input)).toThrow(
      expect.objectContaining({ code: "INDEX_INVALID_QUERY" }),
    );
  });

  it("retains declared eligibility even if the selected output has no inputs", async () => {
    const header = defineIndex({
      name: "metadata",
      sources: { x: from(Customer, ({ doc }) => ({ label: doc.header.name })) },
      query: ({ db }) =>
        db.selectFrom("x").select((eb) => eb.fn.countAll().as("n")),
      key: [],
    });
    const global = defineIndex({
      name: "domain",
      sources: { x: Customer },
      query: ({ db }) =>
        db.selectFrom("x").select((eb) => eb.fn.countAll().as("n")),
      key: [],
    });
    expect(global.dependencies[0].paths).toEqual([["state", "global"]]);
    expect(header.dependencies[0].paths).toEqual([["header"]]);
    const contribution = await projectIndexSource(
      header,
      "x",
      customer("c", "name"),
    );
    expect(contribution[0].columns).toEqual({});
    expect(evaluatePackageIndex(header, { x: contribution })).toEqual([
      { key: [], value: { n: "1" } },
    ]);
  });
});
