import { describe, expect, it } from "vitest";
import {
  compareIndexHits,
  defineIndex,
  encodeIndexKey,
  indexHitPosition,
  normalizeIndexQuery,
  normalizeIndexScalar,
  type IndexHit,
} from "@powerhousedao/shared/definition";
import { evaluatePackageIndex } from "@powerhousedao/shared/definition/internal";
import { Customer, Invoice, customer, invoice, rows } from "./fixtures.js";

const alphabet = [
  "",
  "\0",
  "A",
  "A\0",
  "A\0B",
  "e\u0301",
  "\u00e9",
  "\ud7ff",
  "\ue000",
  "\ufffd",
  "\uffff",
  "\u{10000}",
  "\u{10001}",
  "\u{103ff}",
  "\u{10400}",
  "\u{1f600}",
  "\u{20000}",
  "\u{10ffff}",
];
const prefix = "a\u{1f600}\0".repeat(48);

function utf8(a: string, b: string) {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

function names(direction: "asc" | "desc") {
  return defineIndex({
    name: "customerNames",
    sources: { c: Customer },
    query: ({ db }) => db.selectFrom("c").select("c.name"),
    key: ["name"],
    order: [direction],
  });
}

describe("portable relation ordering", () => {
  it.each(["asc", "desc"] as const)(
    "matches UTF-8 bytes and encoded keys in %s order across BMP and supplementary characters",
    (direction) => {
      const index = names(direction);
      const words = [...alphabet, ...alphabet.map((word) => prefix + word)];
      for (const a of words) {
        const left = { key: [a] };
        const encoded = encodeIndexKey(index.key, left.key);
        for (const b of words) {
          const right = { key: [b] };
          const expected = direction === "asc" ? utf8(a, b) : utf8(b, a);
          expect(Math.sign(compareIndexHits(index, left, right)) || 0).toBe(
            expected,
          );
          expect(
            Buffer.compare(encoded, encodeIndexKey(index.key, right.key)),
          ).toBe(expected);
        }
      }
    },
  );

  it("applies a range to the first component when the caller omits the prefix", async () => {
    const index = names("desc");
    const input = await rows(index, {
      c: [customer("a", "A"), customer("b", "B"), customer("c", "C")],
    });
    expect(
      evaluatePackageIndex(index, input, { range: { gt: "A", lt: "C" } }),
    ).toEqual([{ key: ["B"], documentId: "b", branch: "main" }]);
  });

  it("rejects lone surrogates at input boundaries while keeping valid pairs", () => {
    const index = names("asc");
    const field = index.key[0];
    for (const malformed of [
      "\ud800",
      "\udfff",
      "a\ud800z",
      "\udc00\ud800",
      "\u{1f600}\udfff",
      prefix + "\ud800",
    ]) {
      expect(() => normalizeIndexScalar(field, malformed)).toThrow(TypeError);
      expect(() => encodeIndexKey(index.key, [malformed])).toThrow(TypeError);
      expect(() => normalizeIndexQuery(index, { eq: [malformed] })).toThrow(
        expect.objectContaining({ code: "INDEX_INVALID_QUERY" }),
      );
    }
    expect(normalizeIndexScalar(field, "\ud800\udc00")).toBe("\u{10000}");
  });

  it("orders equal-key outer joins by arm, root and private identity after rebuilding", async () => {
    const index = defineIndex({
      name: "combinedInvoices",
      sources: { i: Invoice, c: Customer, j: Invoice, d: Customer },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .leftJoin("c", "i.customerId", "c.country")
          .select(["i.qty", "i.status", "c.name"])
          .unionAll(
            db
              .selectFrom("j")
              .leftJoin("d", "j.customerId", "d.country")
              .select(["j.qty", "j.status", "d.name"]),
          ),
      key: ["qty", "status"],
      order: [{ direction: "desc", nulls: "first" }, "asc"],
    });
    const buyers = ["\u{10000}", "\uffff", "\u{10ffff}", "\ue000", "a"].map(
      (suffix, n) => ({ id: "b" + suffix, name: "buyer" + n }),
    );
    const bills = alphabet.map((suffix, n) => ({
      id: "i" + suffix,
      qty: n % 3 === 0 ? null : n % 2,
      status: n % 2 === 0 ? "\u{10000}" : "\ue000",
      customerId: n % 5 === 0 ? "missing" : "DE",
    }));
    const i = bills.map((bill) => invoice(bill.id, 0, bill));
    const c = buyers.map((buyer) => customer(buyer.id, buyer.name));
    const input = await rows(index, { i, c, j: i, d: c });
    const hits = evaluatePackageIndex(index, input);
    const rebuilt = evaluatePackageIndex(
      index,
      Object.fromEntries(
        Object.entries(input).map(([alias, contributions]) => [
          alias,
          [...contributions].reverse(),
        ]),
      ),
    );

    const expected = bills
      .flatMap((bill) => [0, 1].map((arm) => ({ ...bill, arm })))
      .sort(
        (a, b) =>
          (a.qty === b.qty
            ? 0
            : a.qty === null
              ? -1
              : b.qty === null
                ? 1
                : b.qty - a.qty) ||
          utf8(a.status, b.status) ||
          a.arm - b.arm ||
          utf8(a.id, b.id),
      )
      .flatMap((bill) => {
        const matches =
          bill.customerId === "DE"
            ? buyers
                .toSorted((a, b) => utf8(a.id, b.id))
                .map((buyer) => buyer.name)
            : [null];
        return matches.map((name) => ({
          key: [bill.qty, bill.status],
          arm: bill.arm,
          documentId: bill.id,
          branch: "main",
          value: { name },
        }));
      });
    expect(hits).toEqual(expected);
    expect(rebuilt).toEqual(expected);
    const positions = hits.map(indexHitPosition);
    for (const [n, position] of positions.entries()) {
      expect(position).not.toHaveProperty("value");
      expect(compareIndexHits(index, rebuilt[n], position)).toBe(0);
      if (n) {
        expect(compareIndexHits(index, rebuilt[n - 1], position)).toBeLessThan(
          0,
        );
        expect(
          compareIndexHits(index, position, rebuilt[n - 1]),
        ).toBeGreaterThan(0);
      }
      if (n >= 2)
        expect(
          compareIndexHits(index, positions[n - 2], position),
        ).toBeLessThan(0);
    }
  });

  it("compares tuple prefixes and successive tie-breakers in scalar order", () => {
    const index = names("asc");
    const first: IndexHit = {
      key: ["a"],
      documentId: "doc",
      itemId: ["x"],
      branch: "a",
      arm: 0,
      score: 1,
      distance: 0,
    };
    const expected = [
      first,
      { ...first, itemId: ["x", "\uffff"] },
      { ...first, itemId: ["x", "\u{10000}"] },
      { ...first, itemId: ["x", "\u{10000}"], branch: "\uffff" },
      { ...first, itemId: ["x", "\u{10000}"], branch: "\u{10000}" },
      { ...first, documentId: "doc\uffff" },
      { ...first, documentId: "doc\u{10000}" },
      { ...first, arm: 1 },
      { ...first, key: ["b"] },
      { ...first, distance: 1 },
      { ...first, score: 0 },
    ];
    for (const [a, left] of expected.entries())
      for (const [b, right] of expected.entries())
        expect(
          Math.sign(compareIndexHits(index, left, indexHitPosition(right))),
        ).toBe(Math.sign(a - b));
  });
});
