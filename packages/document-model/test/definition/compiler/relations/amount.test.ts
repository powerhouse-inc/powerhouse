import { describe, expect, expectTypeOf, it } from "vitest";
import {
  defineDocumentModel,
  defineIndex,
  from,
  materialize,
  ph,
  sealIndexPlan,
  type IndexHitOf,
} from "@powerhousedao/shared/definition";
import {
  evaluatePackageIndex,
  projectIndexSource,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/index";
import { previewIndex } from "document-model/tooling";
import { doc, rows } from "./fixtures.js";

const model = defineDocumentModel({
  id: "test/payment",
  name: "Payment",
  version: 1,
  extension: "test",
  author: { name: "Powerhouse" },
  description: "",
  scopes: {
    global: {
      schema: ph.object("PaymentState", {
        fields: {
          gross: ph.Amount({ required: true }),
          fee: ph.Amount(),
          currency: ph.String({ required: true }),
        },
      }),
      initialValue: {
        gross: { unit: "USD", value: 0 },
        fee: null,
        currency: "EUR",
      },
    },
  },
});
const Payment = materialize(model.version({ modules: [] }));
function payments(scale: number) {
  return from(Payment, ({ doc, amount }) => {
    const gross = amount(doc.state.global.gross, { scale });
    return { sum: gross.minor, denomination: gross.unit };
  });
}
const report = defineIndex({
  name: "report",
  sources: { p: payments(2) },
  query: ({ db }) =>
    db
      .selectFrom("p")
      .select("p.denomination")
      .select((eb) => [
        eb.fn.sum("p.sum").as("total"),
        eb.fn.avg("p.sum").as("average"),
      ])
      .groupBy("p.denomination"),
  key: ["denomination"],
  measures: {
    total: { unit: "denomination" },
    average: { unit: "denomination", scale: 0, rounding: "halfEven" },
  },
});
const payment = (id: string, value: number, unit = "USD") =>
  doc(id, { gross: { unit, value }, fee: null, currency: "EUR" });

describe("Amount conversion on a model relation", () => {
  it("projects signed minor units and rounds a per-currency average exactly once", async () => {
    expectTypeOf<IndexHitOf<typeof report>["value"]>().toEqualTypeOf<{
      total: string;
      average: string;
    }>();
    const input = await rows(report, {
      p: [
        payment("a", 1.1),
        payment("b", 1.11),
        payment("c", -0.05, "EUR"),
        payment("d", -0.02, "EUR"),
      ],
    });
    expect(input.p[0].columns).toEqual({ sum: "110", denomination: "USD" });
    expect(evaluatePackageIndex(report, input)).toMatchObject([
      { key: ["EUR"], value: { total: "-7", average: "-4" } },
      { key: ["USD"], value: { total: "221", average: "110" } },
    ]);
    expect(report.dependencies[0].paths).toEqual([
      ["state", "global", "gross"],
    ]);
    validatePackageIndex(JSON.parse(JSON.stringify(report)), [Payment]);
    const preview = await previewIndex(report, {
      sources: { p: [payment("a", 1.1), payment("b", 1.11)] },
      membership: [],
      grants: {
        subject: "reader",
        drives: [],
        documents: [{ id: "a", branch: "main", scopes: ["global"] }],
      },
    });
    expect(preview).toMatchObject({
      status: "ok",
      entries: [{ key: ["USD"], value: { total: "110", average: "110" } }],
    });
  });

  it("bounds conversion by decimal representability and applies int32 only to the finalized total", async () => {
    const limited = defineIndex({
      name: "limited",
      sources: { p: payments(2) },
      query: ({ db }) =>
        db
          .selectFrom("p")
          .select("p.denomination")
          .select((eb) => eb.fn.sum("p.sum").as("bounded"))
          .groupBy("p.denomination"),
      key: ["denomination"],
      measures: { bounded: { unit: "denomination", encoding: "int32" } },
    });
    const inputs = await rows(limited, {
      p: [payment("a", 21474836.47), payment("b", 0.01), payment("c", -0.01)],
    });
    expect(evaluatePackageIndex(limited, inputs)[0].value).toEqual({
      bounded: 2147483647,
    });
    expect(() =>
      evaluatePackageIndex(limited, { p: inputs.p.slice(0, 2) }),
    ).toThrow(expect.objectContaining({ code: "INDEX_OVERFLOW" }));
    for (const bad of [
      payment("a", 1.005),
      payment("a", 0.1 + 0.2),
      payment("a", Number.MAX_SAFE_INTEGER),
      payment("a", Infinity),
      payment("a", 1, " "),
      doc("a", { gross: { value: 1 } }),
      doc("a", { gross: { unit: "USD", value: null } }),
      doc("a", { gross: null }),
    ])
      await expect(projectIndexSource(report, "p", bad)).rejects.toMatchObject({
        code: "PH-DM-INDEX-INPUT",
      });
    const large = await rows(report, {
      p: [
        payment("d", 42_000_000_000_000),
        payment("e", 42_000_000_000_000),
        payment("f", 42_000_000_000_000),
      ],
    });
    expect(evaluatePackageIndex(report, large)[0].value).toMatchObject({
      total: "12600000000000000",
    });
  });

  it("accepts a missing optional amount only under an explicit skip and refuses partially supplied values", async () => {
    function fees(onNull: "skip" | "reject") {
      return defineIndex({
        name: "fees",
        sources: {
          p: from(Payment, ({ doc, amount }) => {
            const fee = amount(doc.state.global.fee, { scale: 8, onNull });
            return { qty: fee.minor, unit: fee.unit };
          }),
        },
        query: ({ db }) => db.selectFrom("p").select(["p.unit", "p.qty"]),
        key: ["unit"],
      });
    }
    const optional = fees("skip");
    await expect(
      projectIndexSource(optional, "p", payment("a", 1)),
    ).resolves.toEqual([]);
    await expect(
      projectIndexSource(fees("reject"), "p", payment("a", 1)),
    ).rejects.toThrow();
    await expect(
      projectIndexSource(optional, "p", doc("a", { fee: { value: 1 } })),
    ).rejects.toThrow();
    await expect(
      projectIndexSource(
        optional,
        "p",
        doc("a", { fee: { unit: "token", value: 1e-8 } }),
      ),
    ).resolves.toMatchObject([{ columns: { unit: "token", qty: "1" } }]);
  });

  it("rejects unmatched unit projections, mixed scales, and re-signed false provenance", () => {
    for (const scale of [-1, 0.5, 324]) expect(() => payments(scale)).toThrow();
    expect(() =>
      defineIndex({
        name: "unbound",
        sources: { p: payments(2) },
        query: ({ db }) =>
          db.selectFrom("p").select((eb) => eb.fn.sum("p.sum").as("result")),
        key: [],
      }),
    ).toThrow(/partition/);
    expect(() =>
      defineIndex({
        name: "fakeUnit",
        sources: {
          p: from(Payment, ({ doc, amount }) => ({
            value: amount(doc.state.global.gross, { scale: 2 }).minor,
            currency: doc.state.global.currency,
          })),
        },
        query: ({ db }) =>
          db
            .selectFrom("p")
            .select("p.currency")
            .select((eb) => eb.fn.sum("p.value").as("result"))
            .groupBy("p.currency"),
        key: ["currency"],
        measures: { result: { unit: "currency" } },
      }),
    ).toThrow(/not proven/);
    expect(() =>
      defineIndex({
        name: "mixedScales",
        sources: { a: payments(2), b: payments(4) },
        query: ({ db }) =>
          db
            .selectFrom(
              db
                .selectFrom("a")
                .select(["a.sum", "a.denomination"])
                .unionAll(
                  db.selectFrom("b").select(["b.sum", "b.denomination"]),
                )
                .as("amounts"),
            )
            .select("amounts.denomination")
            .select((eb) => eb.fn.sum("amounts.sum").as("total"))
            .groupBy("amounts.denomination"),
        key: ["denomination"],
        measures: { total: { unit: "denomination" } },
      }),
    ).toThrow(/scale/);
    const { planDigest: _, ...draft } = structuredClone(report);
    const sources = (
      draft as unknown as {
        sources: { p: { columns: Record<string, { path: string[] }> }[] };
      }
    ).sources;
    sources.p[0].columns.denomination.path[2] = "currency";
    expect(() =>
      validatePackageIndex(sealIndexPlan(draft), [Payment]),
    ).toThrow();
  });
});
