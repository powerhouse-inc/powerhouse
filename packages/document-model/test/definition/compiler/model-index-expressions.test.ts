import { describe, expect, expectTypeOf, it } from "vitest";
import {
  defineDocumentModel,
  materialize,
  ph,
  projectModelIndex,
  validateModelIndex,
  type IndexKeyOf,
  type IndexHandle,
} from "@powerhousedao/shared/definition";
import {
  compileIndexExpression,
  evaluateIndexExpression,
  validateIndexExpression,
} from "@powerhousedao/shared/definition/compiler/indexes/model/expressions";
import { canonicalDigest } from "@powerhousedao/shared/definition/kernel/primitives";
import {
  indexLowercase,
  indexSearchText,
  indexUppercase,
} from "@powerhousedao/shared/definition/compiler/indexes/model/unicode";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const required = { required: true } as const;
const Risk = ph.enum("Risk", { values: [{ name: "HIGHER" }, "LOW"] });
const model = defineDocumentModel({
  name: "Invoice",
  id: "test/invoice",
  description: "",
  extension: "",
  version: 1,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          score: ph.Int(required),
          paid: ph.Int(required),
          currency: ph.String(required),
          email: ph.String(),
          qty: ph.Float(),
          total: ph.Float(required),
          due: ph.Date(required),
          stamp: ph.DateTime(required),
          risk: ph.ref(Risk, required),
        },
      }),
      initialValue: {
        score: 0,
        paid: 0,
        currency: "EUR",
        email: null,
        qty: null,
        total: 0,
        due: "2024-01-01T00:00:00Z",
        stamp: "2024-01-01T00:00:00Z",
        risk: "LOW",
      },
    },
  },
});

const Invoice = materialize(
  model.version({
    modules: [],
    indexes: ({ doc, index, eb }) => {
      const g = doc.state.global;
      const nonzero = eb(g.qty, "!=", 0);
      const quotient = eb(eb(g.total, "/", g.qty), ">", 5);
      const risk = eb
        .case()
        .when(g.score, ">", 80)
        .then("HIGHER" as const)
        .else("LOW" as const)
        .end();
      return {
        byRisk: index({ key: [Risk], expression: risk }).order([
          { enumOrder: ["LOW", "HIGHER"] },
        ]),
        byRiskRef: index({ key: [ph.ref(Risk, required)], expression: risk }),
        byStoredRisk: index(g.risk),
        byBalance: index([g.currency, eb(g.score, "-", g.paid)]),
        byEmail: index(
          eb.fn<string>("lower", [eb.fn<string>("trim", [g.email])]),
        ),
        fullname: index(
          eb.fn<string>("concat", [
            g.currency,
            eb.val(" "),
            eb.fn<string>("upper", [g.email]),
          ]),
        ),
        absent: index(g.score).where(eb.fn<boolean>("is_missing", [g.email])),
        missingOrNull: index(g.score).where(eb(g.email, "is", null)),
        present: index(g.score).where(eb.not(eb(g.email, "is", null))),
        guarded: index(g.total).where(nonzero).where(quotient),
        reversed: index(g.total).where(quotient).where(nonzero),
        conjunction: index(g.total).where(eb.and([nonzero, quotient])),
        either: index(g.total).where(eb.or([eb(g.qty, "=", 0), quotient])),
        fallback: index(eb.fn.coalesce(g.total, eb(g.total, "/", g.qty))),
        selected: index(
          eb
            .case()
            .when(g.qty, "=", 0)
            .then(g.total)
            .else(eb(g.total, "/", g.qty))
            .end(),
        ),
        allowed: index(g.total).where(eb(g.currency, "in", ["USD", "EUR"])),
        empty: index(g.total).where(eb(g.currency, "in", [])),
        before: index(g.total).where(eb(g.risk, "<", "LOW")),
        float: index(eb(g.total, "+", 0.2)),
        left: index(eb(eb(g.total, "+", 0.2), "+", 0.3)),
        right: index(eb(g.total, "+", eb(eb.val(0.2), "+", 0.3))),
        ratio: index(eb(eb.fn<number>("to_float", [g.score]), "/", g.qty)),
        decimal: index(
          eb.fn<string>("divide_decimal", [
            g.score,
            g.paid,
            eb.val(8),
            eb.val(2),
            eb.val("halfEven"),
          ]),
        ),
        fixed: index(
          eb.fn<string>("to_decimal", [g.score, eb.val(5), eb.val(2)]),
        ),
        instant: index([g.due, g.stamp]),
        day: index(
          eb.fn<string>("calendar_day", [g.due, eb.val("Europe/Berlin")]),
        ),
        year: index(eb.fn<number>("year", [g.due])),
      };
    },
  }),
);
const plans = Invoice.indexes;
const doc = (state: unknown) => ({
  header: { id: "inv", branch: "main" },
  state: { document: { version: 1 }, global: state },
});
async function keys(handle: IndexHandle, state: unknown) {
  const result = await projectModelIndex(handle, doc(state));
  return result.entries.map((entry) => entry.key);
}

describe("portable model expression semantics", () => {
  it("matches the Unicode 16.0 reference over every scalar for native case and NFKC search tokens", () => {
    const blocks: string[] = [];
    const size = 2048;
    for (let first = 0; first <= 0x10ffff; first += size) {
      if (first === 0xd800) continue;
      const text = Array.from({ length: size }, (_, i) =>
        String.fromCodePoint(first + i),
      ).join("\0");
      const terms = indexSearchText(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
      blocks.push(
        canonicalDigest([
          indexLowercase(text),
          indexUppercase(text),
          terms.join(" "),
        ]),
      );
    }
    // Generated with the unmodified Unicode 16.0 operations from Node 22.20.
    expect(canonicalDigest(blocks)).toBe(
      "sha256:fd71eecfdd4fd5dda22ad7e8d27e245239eca04d56b6ce03f093667676cf6f10",
    );
  });
  it("round-trips every supported billing expression without executable nodes", () => {
    for (const plan of Object.values(plans))
      expect(() =>
        validateModelIndex(JSON.parse(JSON.stringify(plan)), Invoice),
      ).not.toThrow();
  });
  it("retains enum literals and domains, including explicit order", async () => {
    expectTypeOf<IndexKeyOf<typeof plans.byRisk>>().toEqualTypeOf<
      readonly ["HIGHER" | "LOW"]
    >();
    expectTypeOf<IndexKeyOf<typeof plans.byRiskRef>>().toEqualTypeOf<
      readonly ["HIGHER" | "LOW"]
    >();
    expectTypeOf<IndexKeyOf<typeof plans.byStoredRisk>>().toEqualTypeOf<
      readonly ["HIGHER" | "LOW"]
    >();
    expectTypeOf<IndexKeyOf<typeof plans.byBalance>>().toEqualTypeOf<
      readonly [string, number]
    >();
    expect(plans.byRisk.key[0].enumOrder).toEqual(["LOW", "HIGHER"]);
    expect(plans.byRiskRef.key).toEqual(plans.byStoredRisk.key);
    expect(plans.byRisk.key[0].type).toBe(plans.byStoredRisk.key[0].type);
    await expect(keys(plans.byRisk, { score: 80 })).resolves.toEqual([["LOW"]]);
    await expect(keys(plans.byRisk, { score: 81 })).resolves.toEqual([
      ["HIGHER"],
    ]);
    await expect(
      keys(plans.byStoredRisk, { risk: "HIGH" }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-INPUT" });
    await expect(
      keys(plans.before, { total: 8, risk: "HIGHER" }),
    ).resolves.toEqual([[8]]);
  });
  it("evaluates predicates in order with three-valued logic and lazy results", async () => {
    const input = { total: 10, qty: 0 };
    await expect(keys(plans.guarded, input)).resolves.toEqual([]);
    await expect(keys(plans.conjunction, input)).resolves.toEqual([]);
    await expect(keys(plans.reversed, input)).rejects.toMatchObject({
      code: "PH-DM-INDEX-EXPRESSION",
    });
    await expect(keys(plans.either, input)).resolves.toEqual([[10]]);
    await expect(keys(plans.fallback, input)).resolves.toEqual([[10]]);
    await expect(keys(plans.selected, input)).resolves.toEqual([[10]]);
    for (const plan of [
      plans.guarded,
      plans.reversed,
      plans.conjunction,
      plans.either,
    ]) {
      await expect(keys(plan, { ...input, qty: null })).resolves.toEqual([]);
      await expect(keys(plan, { ...input, qty: 1 })).resolves.toEqual([[10]]);
    }
    await expect(
      keys(plans.allowed, { total: 0, currency: "EUR" }),
    ).resolves.toEqual([[0]]);
    await expect(
      keys(plans.empty, { total: 0, currency: "EUR" }),
    ).resolves.toEqual([]);
  });
  it("pins Unicode 16 casing without normalizing ordered keys, and normalizes search words", async () => {
    await expect(
      keys(plans.byEmail, {
        email: "\ufeffİE\u0301 ʕΣ AΣʕ ʕʕΣ AΣ\u0301B \u{10d50}\u2000",
      }),
    ).resolves.toEqual([["i\u0307e\u0301 ʕς aσʕ ʕʕς aσ\u0301b \u{10d70}"]]);
    const additions = "\ua7ce\ua7cf\ua7d2\ua7d4\u{16ea0}\u{16ebb}";
    await expect(keys(plans.byEmail, { email: additions })).resolves.toEqual([
      [additions],
    ]);
    await expect(
      keys(plans.fullname, {
        currency: "USD",
        email: "\ua7d3\ua7d5 " + additions,
      }),
    ).resolves.toEqual([["USD \ua7d3\ua7d5 " + additions]]);
    expect(indexSearchText("ＡﬃE\u0301\ua7f1ß\u{323b0}DE")).toBe("affié ß de");
  });
  it("distinguishes missing fields, nulls, whitespace and empty strings", async () => {
    await expect(keys(plans.absent, { score: 4 })).resolves.toEqual([[4]]);
    await expect(
      keys(plans.absent, { score: 4, email: null }),
    ).resolves.toEqual([]);
    await expect(keys(plans.missingOrNull, { score: 4 })).resolves.toEqual([
      [4],
    ]);
    await expect(keys(plans.present, { score: 4, email: "" })).resolves.toEqual(
      [[4]],
    );
    await expect(
      keys(plans.byEmail, { email: "\t  PiÉrRe@EXAMPLE.ORG\u3000" }),
    ).resolves.toEqual([["piérre@example.org"]]);
    await expect(
      keys(plans.fullname, { currency: "USD", email: "straße" }),
    ).resolves.toEqual([["USD STRASSE"]]);
    await expect(keys(plans.byEmail, { email: null })).resolves.toEqual([]);
  });
  it("checks int32 overflow at each node, preserves binary64 order, and rounds decimal ties once", async () => {
    const max = { currency: "USD", score: 2147483647, paid: -1 };
    await expect(keys(plans.byBalance, max)).rejects.toMatchObject({
      code: "PH-DM-INDEX-EXPRESSION",
    });
    await expect(
      keys(plans.byBalance, { ...max, score: 2147483648 }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-INPUT" });
    await expect(keys(plans.float, { total: 0.1 })).resolves.toEqual([
      [0.30000000000000004],
    ]);
    expect(await keys(plans.left, { total: 0.1 })).not.toEqual(
      await keys(plans.right, { total: 0.1 }),
    );
    await expect(keys(plans.ratio, { score: 1, qty: 2 })).resolves.toEqual([
      [0.5],
    ]);
    for (const [score, expected] of [
      [1, "0.12"],
      [3, "0.38"],
      [-1, "-0.12"],
      [-3, "-0.38"],
    ] as const) {
      await expect(keys(plans.decimal, { score, paid: 8 })).resolves.toEqual([
        [expected],
      ]);
    }
    await expect(keys(plans.fixed, { score: 99 })).resolves.toEqual([
      ["99.00"],
    ]);
    await expect(keys(plans.fixed, { score: 1000 })).rejects.toMatchObject({
      code: "PH-DM-INDEX-EXPRESSION",
    });
  });
  it("normalizes exact instants and uses the Berlin daylight-saving boundaries", async () => {
    const stamp = "2024-06-01T01:02:03.00000000002Z";
    await expect(
      keys(plans.instant, { due: "2024-06-01T01:02:03.0100000Z", stamp }),
    ).resolves.toEqual([["2024-06-01T01:02:03.01Z", stamp]]);
    await expect(
      keys(plans.instant, { due: "2024-06-01", stamp }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-INPUT" });
    await expect(
      keys(plans.instant, { due: stamp, stamp: "2024-06-01" }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-INPUT" });
    for (const [due, expected] of [
      ["2024-03-30T22:59:59.999999999Z", "2024-03-30"],
      ["2024-03-30T23:00:00Z", "2024-03-31"],
      ["2024-03-31T21:59:59Z", "2024-03-31"],
      ["2024-03-31T22:00:00Z", "2024-04-01"],
      ["2024-10-26T22:00:00Z", "2024-10-27"],
      ["2024-10-27T22:59:59Z", "2024-10-27"],
      ["2024-10-27T23:00:00Z", "2024-10-28"],
    ])
      await expect(keys(plans.day, { due })).resolves.toEqual([[expected]]);
    await expect(
      keys(plans.year, { due: "2024-12-31T23:59:59.999999Z" }),
    ).resolves.toEqual([[2024]]);
  });
});

it("refuses invalid dead cases, implicit domains, unsupported nodes and forged imports", () => {
  type InvoiceContext = Parameters<
    NonNullable<Parameters<typeof model.version>[0]["indexes"]>
  >[0];
  type InvalidContext = Pick<InvoiceContext, "doc"> & {
    eb: {
      (...args: unknown[]): unknown;
      fn(name: string, args: unknown[]): unknown;
      case: InvoiceContext["eb"]["case"];
    };
    index: (value: unknown) => unknown;
  };
  const invalids: ((context: InvalidContext) => unknown)[] = [
    ({ index, eb, doc }) =>
      index({
        key: [Risk],
        expression: eb
          .case()
          .when(doc.state.global.score, ">", 80)
          .then("HIGHER")
          .else("HIGH")
          .end(),
      }),
    ({ index, eb, doc }) =>
      index({
        key: [Risk],
        expression: eb.fn("lower", [doc.state.global.currency]),
      }),
    ({ index, eb, doc }) => index(eb(doc.state.global.score, "=", 2147483648)),
    ({ index, eb, doc }) => index(eb(doc.state.global.score, "/", 2)),
    ({ index, eb, doc }) =>
      index(eb(doc.state.global.score, "+", doc.state.global.total)),
    ({ index, eb, doc }) =>
      index(
        eb.fn("calendar_day", [
          doc.state.global.due,
          doc.state.global.currency,
        ]),
      ),
    ({ index, eb }) => index(eb.fn("random", [])),
    ({ index, eb }) =>
      index(
        eb.fn("lower", [
          {
            expressionType: undefined,
            toOperationNode: () => ({
              kind: "RawNode",
              sqlFragments: ["?"],
              parameters: [],
            }),
          },
        ]),
      ),
    ({ index }) =>
      index({
        toOperationNode: () => ({
          kind: "ValueNode",
          value: 1,
          injected: true,
        }),
      }),
  ];
  for (const invalid of invalids) {
    const diagnostics = diagnosticsOf(() =>
      model.version({
        modules: [],
        indexes: (context) => ({
          bad: invalid(context as unknown as InvalidContext) as never,
        }),
      }),
    );
    expect(diagnostics[0]).toMatchObject({ code: "PH-DM-INDEX-EXPRESSION" });
  }
  const { planDigest: _, ...body } = structuredClone(
    plans.byBalance,
  ) as IndexHandle & {
    expressions: { args: { field: { codec: string } }[] }[];
  };
  body.expressions[1].args[1].field.codec = "float-v1";
  expect(() =>
    validateModelIndex({ ...body, planDigest: canonicalDigest(body) }, Invoice),
  ).toThrow();
  const cycle = { kind: "ParensNode", node: {} };
  cycle.node = cycle;
  expect(() =>
    compileIndexExpression(cycle, () => {
      throw new Error("unexpected");
    }),
  ).toThrow(/depth/);
});

it("lowers captured Kysely trees to the same portable result independent of generated names", () => {
  const field = { type: "Int", codec: "int-v1", nullable: false };
  function captured(name: string) {
    return compileIndexExpression(
      {
        kind: "BinaryOperationNode",
        leftOperand: {
          kind: "ReferenceNode",
          column: {
            kind: "ColumnNode",
            column: { kind: "IdentifierNode", name },
          },
        },
        operator: { kind: "OperatorNode", operator: "-" },
        rightOperand: { kind: "ValueNode", value: 4 },
      },
      () => ({ field, alias: "doc", path: ["state", "global", "score"] }),
    );
  }
  const expression = captured("i13");
  expect(expression).toStrictEqual(captured("generated42"));
  expect(() => validateIndexExpression(expression, () => field)).not.toThrow();
  for (const score of [-7, 0, 4, 2147483647])
    expect(evaluateIndexExpression(expression, () => score)).toBe(score - 4);
});
