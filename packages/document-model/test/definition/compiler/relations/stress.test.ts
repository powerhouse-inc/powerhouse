import { describe, expect, it } from "vitest";
import {
  compareIndexHits,
  ph,
  type IndexContribution,
  type IndexSourceDocument,
} from "@powerhousedao/shared/definition";
import {
  defineIndex,
  evaluatePackageIndex,
  IndexCandidateProjection,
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

function randomSequence(seed: number) {
  return (size: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * size) / 4294967296);
  };
}

interface Fact {
  id: string;
  customer: string;
  amount: number;
  currency: string;
  open: boolean;
  visible: boolean;
}
interface Account {
  id: string;
  name: string;
  visible: boolean;
}

function oracle(invoices: readonly Fact[], accounts: readonly Account[]) {
  const customers = new Map(
    accounts.filter((a) => a.visible).map((a) => [a.id, a.name]),
  );
  const groups = new Map<
    string,
    { key: string[]; amount: number; count: number }
  >();
  for (const invoice of invoices) {
    const name = customers.get(invoice.customer);
    if (!invoice.open || !invoice.visible || name === undefined) continue;
    const key = [invoice.customer, invoice.currency, name];
    const id = key.join("/");
    const group = groups.get(id) ?? { key, amount: 0, count: 0 };
    group.amount += invoice.amount;
    group.count++;
    groups.set(id, group);
  }
  const money = new Intl.NumberFormat("en-US", {
    useGrouping: false,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    roundingMode: "halfEven",
  });
  return [...groups.values()]
    .sort((a, b) => {
      for (let i = 0; i < a.key.length; i++) {
        const comparison = Buffer.compare(
          Buffer.from(a.key[i]),
          Buffer.from(b.key[i]),
        );
        if (comparison) return comparison;
      }
      return 0;
    })
    .map((g) => ({
      key: g.key,
      value: {
        invoices: String(g.count),
        totalMinor: String(g.amount),
        averageMinor: money.format(g.amount / g.count),
      },
    }));
}

function document(fact: Fact): IndexSourceDocument {
  return invoice(fact.id, fact.amount, {
    customerId: fact.customer,
    currency: fact.currency,
    status: fact.open ? "OPEN" : "CLOSED",
  });
}

describe("independent package query reference", () => {
  it("matches a rebuilt billing view and a reordered view after edits, moves and revocations", async () => {
    const next = randomSequence(53);
    const accounts = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i),
      name: i % 2 ? "Acme" : "Beta",
      visible: next(5) !== 0,
    }));
    const currencies = ["GBP", "EUR", "USD", "JPY"];
    const facts = Array.from({ length: 30_000 }, (_, i) => ({
      id: "i" + i,
      customer: String(next(1100)),
      amount: next(1_000_000),
      currency: currencies[next(currencies.length)],
      open: next(5) !== 0,
      visible: next(7) !== 0,
    }));
    for (let cycle = 0; cycle < 3; cycle++) {
      const expected = oracle(facts, accounts);
      const plan: unknown = JSON.parse(JSON.stringify(revenue));
      validatePackageIndex(plan, [Invoice, Customer]);
      const authorized = await rows(plan, {
        invoice: facts.filter((f) => f.visible).map(document),
        customer: accounts
          .filter((c) => c.visible)
          .map((c) => customer(c.id, c.name)),
      });
      expect(evaluatePackageIndex(plan, authorized)).toEqual(expected);
      expect(
        evaluatePackageIndex(plan, {
          invoice: authorized.invoice.reverse(),
          customer: authorized.customer.reverse(),
        }),
      ).toEqual(expected);
      for (let edit = 0; edit < 1500; edit++) {
        const changed = facts[next(facts.length)];
        changed.open = !changed.open;
        changed.visible = next(4) > 0;
        changed.customer = String(next(1100));
        changed.amount = next(1_000_000);
        accounts[next(accounts.length)].visible = next(2) === 1;
      }
    }
  }, 30_000);

  it("compares both join strategies and every continuation boundary to a separate nested-loop model", async () => {
    const report = (execution: "query" | "materialized") =>
      defineIndex({
        name: "activity",
        sources: { i: Invoice, c: Customer, l: Line },
        execution,
        parameters: { minimum: ph.Int({ required: true }) },
        query: ({ db, params }) =>
          db
            .selectFrom("i")
            .innerJoin("c", "c.$id", "i.customerId")
            .leftJoin("l", (join) =>
              join
                .onRef("l.invoiceId", "=", "i.$id")
                .on("l.active", "=", true)
                .on("l.amountMinor", ">=", params.minimum),
            )
            .where("i.status", "=", "OPEN")
            .select(["c.country", "l.amountMinor"]),
        key: ["country", "amountMinor"],
        order: ["asc", { direction: "desc", nulls: "last" }],
      });
    const dynamic = report("query");
    const fixed = report("materialized");
    const next = randomSequence(97);
    const accounts = Array.from({ length: 257 }, (_, n) => ({
      id: "c" + n,
      country: ["DE", "US", "NL"][next(3)],
    }));
    const invoices = Array.from({ length: 2048 }, (_, n) => ({
      id: "i" + n,
      customer: "c" + next(271),
      open: next(4) > 0,
    }));
    const lines = Array.from({ length: 12288 }, (_, n) => ({
      id: "l" + n,
      invoice: "i" + next(2099),
      active: next(5) > 0,
      amount: next(11),
    }));
    for (let cycle = 0; cycle < 4; cycle++) {
      const minimum = cycle * 2;
      const options = { params: { minimum } };
      const known = await rows(fixed, {
        c: accounts.map((c) => customer(c.id, "", c.country)),
        i: invoices.map((i) =>
          invoice(i.id, 0, {
            customerId: i.customer,
            status: i.open ? "OPEN" : "CLOSED",
          }),
        ),
        l: lines.map((l) => line(l.id, l.amount, l.active, l.invoice)),
      });
      const projection = new IndexCandidateProjection(fixed, known);
      const allowed = new Set(
        [...accounts, ...invoices, ...lines]
          .filter(() => next(6) > 0)
          .map((x) => x.id),
      );
      const visible = Object.fromEntries(
        Object.entries(known).map(([alias, list]) => [
          alias,
          list.filter((row) => allowed.has(row.documentId)).reverse(),
        ]),
      );
      const expected: {
        key: readonly [string, number | null];
        documentId: string;
        branch: string;
      }[] = [];
      const active = lines.filter(
        (l) => l.active && l.amount >= minimum && allowed.has(l.id),
      );
      for (const invoice of invoices) {
        if (!invoice.open || !allowed.has(invoice.id)) continue;
        const account = accounts.find(
          (c) => c.id === invoice.customer && allowed.has(c.id),
        );
        if (!account) continue;
        const matches = active.filter((l) => l.invoice === invoice.id);
        for (const match of matches.length ? matches : [null]) {
          expected.push({
            documentId: invoice.id,
            branch: "main",
            key: [account.country, match?.amount ?? null],
          });
        }
      }
      const compare = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
      expected.sort(
        (a, b) =>
          compare(a.key[0], b.key[0]) ||
          (b.key[1] ?? -1) - (a.key[1] ?? -1) ||
          compare(a.documentId, b.documentId),
      );
      const direct = evaluatePackageIndex(dynamic, visible, options);
      const rebuilt = evaluatePackageIndex(
        structuredClone(fixed),
        structuredClone(visible),
        options,
        projection,
      );
      expect(direct).toEqual(expected);
      expect(rebuilt).toEqual(expected);
      for (let at = 1; at < expected.length; at += 1 + next(70)) {
        const cursor = direct[at - 1];
        expect(compareIndexHits(fixed, rebuilt[at - 1], cursor)).toBe(0);
        expect(compareIndexHits(fixed, rebuilt[at], cursor)).toBeGreaterThan(0);
        if (at > 1)
          expect(compareIndexHits(fixed, rebuilt[at - 2], cursor)).toBeLessThan(
            0,
          );
      }
      for (let edit = 0; edit < 300; edit++) {
        invoices[next(invoices.length)].open = next(4) > 0;
        lines[next(lines.length)].invoice = "i" + next(2099);
        lines[next(lines.length)].active = next(3) !== 0;
        accounts[next(accounts.length)].country = ["MX", "CN", "US"][next(3)];
      }
    }
  }, 30_000);

  it("charges the same combinations for sparse visibility with full, stalled and absent candidate data", () => {
    const plan = defineIndex({
      name: "sparse",
      execution: "materialized",
      sources: { i: Invoice, l: Line },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .leftJoin("l", "l.invoiceId", "i.$id")
          .select(["i.status", "l.amountMinor"]),
      key: ["status"],
      limits: { maxRows: 3, maxCombinations: 1 },
    });
    const root = [
      { documentId: "i", branch: "main", columns: { status: "OPEN" } },
    ];
    const full = Array.from({ length: 50_000 }, (_, i) => ({
      documentId: String(i),
      branch: "main",
      columns: { invoiceId: "i", amountMinor: i },
    }));
    const all = new IndexCandidateProjection(plan, { i: root, l: full });
    const stale = new IndexCandidateProjection(plan, { i: root, l: [] });
    for (const graph of [all, stale, undefined]) {
      const query = (l: typeof full) =>
        evaluatePackageIndex(plan, { i: root, l }, {}, graph);
      expect(query([])).toMatchObject([{ value: { amountMinor: null } }]);
      expect(query(full.slice(-1))).toMatchObject([
        { value: { amountMinor: 49_999 } },
      ]);
      expect(() => query(full.slice(-2))).toThrow(
        expect.objectContaining({ code: "INDEX_LIMIT" }),
      );
      expect(
        query([
          { ...full[0], columns: { invoiceId: "other", amountMinor: 0 } },
          full[1],
        ]),
      ).toMatchObject([{ value: { amountMinor: 1 } }]);
    }
  });

  it("enforces the intermediate row ceiling across authorized fan-out and union arms", async () => {
    const plan = defineIndex({
      name: "expansion",
      execution: "materialized",
      sources: { i: Invoice, c: Customer },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .innerJoin("c", "i.status", "c.country")
          .select(["i.status", "c.name"]),
      key: ["status"],
      limits: { maxRows: 6, maxCombinations: 9 },
    });
    const input = await rows(plan, {
      i: ["a", "b", "d"].map((id) => invoice(id, 10, { status: "DE" })),
      c: ["c", "e", "f"].map((id) => customer(id, id, "DE")),
    });
    for (const graph of [
      new IndexCandidateProjection(plan, input),
      undefined,
    ]) {
      expect(
        evaluatePackageIndex(
          plan,
          { ...input, c: input.c.slice(1) },
          {},
          graph,
        ),
      ).toHaveLength(6);
      expect(() => evaluatePackageIndex(plan, input, {}, graph)).toThrow(
        expect.objectContaining({ code: "INDEX_LIMIT" }),
      );
    }
    const arms = defineIndex({
      name: "arms",
      sources: { i: Invoice, j: Invoice, c: Customer },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .innerJoin("c", "i.status", "c.country")
          .select("i.status")
          .unionAll(db.selectFrom("j").select("j.status")),
      key: ["status"],
      limits: { maxRows: 6 },
    });
    const first = { i: input.i, c: input.c.slice(1) };
    expect(evaluatePackageIndex(arms, { ...first, j: [] })).toHaveLength(6);
    expect(() =>
      evaluatePackageIndex(arms, { ...first, j: input.i.slice(0, 1) }),
    ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
  });

  it("fails without returning a partial result when an authorized join exceeds its budget", () => {
    const plan = defineIndex({
      name: "boundedJoin",
      sources: { i: Invoice, l: Line },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .innerJoin("l", "l.invoiceId", "i.$id")
          .select((eb) => eb.fn.countAll().as("count")),
      key: [],
      grain: ["i.$id", "l.$id"],
      limits: { maxCombinations: 20_000 },
    });
    const root = {
      documentId: "root",
      branch: "main",
      columns: { $id: "root" },
    };
    const contributions: IndexContribution[] = Array.from(
      { length: 20_001 },
      (_, i) => ({
        documentId: String(i),
        branch: "main",
        columns: { invoiceId: "root" },
      }),
    );
    const full = { i: [root], l: contributions };
    expect(() => evaluatePackageIndex(plan, full)).toThrow(
      expect.objectContaining({ code: "INDEX_LIMIT" }),
    );
    const visible = { i: [root], l: contributions.slice(1) };
    expect(evaluatePackageIndex(plan, visible)).toEqual([
      { key: [], value: { count: "20000" } },
    ]);
  }, 15_000);
});
