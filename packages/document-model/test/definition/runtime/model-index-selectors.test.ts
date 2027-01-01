import {
  bindModelIndexProgram,
  createIndexSelectorExecutor,
  defineDocumentModel,
  markModelIndexSelector,
  materialize,
  ph,
  projectModelIndex,
  sealIndexSelectorProgram,
  validateModelIndex,
  type IndexHandle,
  type IndexHitOf,
  type IndexKeyOf,
  type ModelIndexOptions,
} from "@powerhousedao/shared/definition";
import { canonicalDigest } from "@powerhousedao/shared/definition/kernel/primitives";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const text = ph.String({ required: true });
const score = ph.Int({ required: true });
const Risk = ph.enum("RiskLevel", { values: ["HIGHER", { name: "LOW" }] });
const item = ph.object("InvoiceLine", {
  fields: { id: text, title: text, amount: score, note: ph.String() },
});
const model = defineDocumentModel({
  name: "Invoice",
  extension: "invoice",
  id: "billing/invoice",
  description: "",
  author: { name: "Test" },
  version: 1,
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          score,
          items: ph.list(ph.ref(item, { required: true }), { required: true }),
          note: ph.String(),
        },
      }),
      initialValue: { score: 0, items: [], note: null },
    },
    local: {
      schema: ph.object("InvoiceLocalState", {
        fields: { favorite: ph.Boolean({ required: true }) },
      }),
      initialValue: { favorite: false },
    },
  },
});
const callback = vi.fn(
  ({ score }: { score: number }): readonly ["HIGHER" | "LOW"] => [
    score > 80 ? "HIGHER" : "LOW",
  ],
);
const Invoice = materialize(
  model.version({
    modules: [],
    indexes: ({ doc, index }) => ({
      risk: index.compute({
        key: [Risk],
        revision: 1,
        inputs: { score: doc.state.global.score },
        select: callback,
      }),
      review: index
        .compute({
          key: [ph.ref(Risk, { required: true })],
          revision: 1,
          reads: ["header", "state.global"],
          select: ({ header, state }) => [
            header.name.startsWith("Review ") || state.global.score > 80
              ? "HIGHER"
              : "LOW",
          ],
        })
        .order([{ enumOrder: ["LOW", "HIGHER"] }]),
      nullable: index
        .compute({
          key: [ph.String()],
          revision: 2,
          inputs: { note: doc.state.global.note },
          select: ({ note }) => [note],
        })
        .order([{ nulls: "first" }]),
      favorite: index.compute({
        key: [score],
        reads: ["state.local", "state.global"],
        revision: 1,
        select: ({ state }) =>
          state.local.favorite ? [state.global.score] : null,
      }),
      items: index.computeMany({
        id: [text, text],
        key: [text],
        include: { amount: score, note: ph.String() },
        revision: 1,
        inputs: { lines: doc.state.global.items },
        select: ({ lines }) =>
          lines.map((line) => ({
            id: [line.id, line.title],
            key: [line.title],
            value: { amount: line.amount, note: line.note ?? null },
          })),
      }),
    }),
  }),
);
const indexes = Invoice.indexes;
const header = {
  id: "inv1",
  documentType: "billing/invoice",
  branch: "main",
  name: "Review now",
  createdAtUtcIso: "2024-04-03T12:00:00.000Z",
  slug: "i",
};
const fixture = (global: unknown) => ({
  header,
  state: { document: { version: 1 }, global, local: { favorite: false } },
});
const valid = { title: "Hardware", id: "x", amount: 0 };
const program = sealIndexSelectorProgram({
  id: ["billing/invoice", 1, "risk", "select"],
  revision: 1,
  toolchain: "test",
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
const bound = (plan: IndexHandle) =>
  bindModelIndexProgram(plan, program.programDigest);
const executor = createIndexSelectorExecutor([program]);
const result = (value: unknown): ModelIndexOptions => ({
  selectorExecutor: () => Promise.resolve(value),
});

describe("isolated model selector projection", () => {
  it("binds program identity without executing declaration code", async () => {
    const risk = bound(indexes.risk);
    validateModelIndex(risk, Invoice);
    expect(risk.planDigest).not.toBe(indexes.risk.planDigest);
    expect(risk.selector).toMatchObject({
      id: program.id,
      revision: 1,
      runtime: 1,
      decoder: 1,
    });
    expect(bound(risk).planDigest).toBe(risk.planDigest);
    expect(() => bindModelIndexProgram(risk, canonicalDigest([]))).toThrow();
    expect(() => markModelIndexSelector(callback, "invalid")).toThrow();
    expectTypeOf<IndexKeyOf<typeof indexes.risk>>().toEqualTypeOf<
      readonly ["HIGHER" | "LOW"]
    >();
    expectTypeOf<IndexKeyOf<typeof indexes.nullable>>().toEqualTypeOf<
      readonly [string | null]
    >();
    expectTypeOf<IndexHitOf<typeof indexes.items>["itemId"]>().toEqualTypeOf<
      readonly [string, string]
    >();
    expectTypeOf<IndexHitOf<typeof indexes.items>["value"]>().toEqualTypeOf<{
      readonly amount: number;
      readonly note: string | null;
    }>();
    expect(indexes.risk.key[0].enumValues).toEqual(["HIGHER", "LOW"]);
    expect(indexes.review.key[0].enumOrder).toEqual(["LOW", "HIGHER"]);
    expect(indexes.favorite.scope).toBe("local");
    await expect(
      projectModelIndex(indexes.risk, fixture({ score: 81 }), {
        selectorExecutor: executor,
      }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-CAPABILITY" });
    await expect(
      projectModelIndex(risk, fixture({ score: 81 })),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-CAPABILITY" });
    for (const [score, level] of [
      [80, "LOW"],
      [81, "HIGHER"],
    ] as const) {
      const projection = await projectModelIndex(
        structuredClone(risk),
        fixture({ score }),
        { selectorExecutor: executor },
      );
      expect(projection.entries).toEqual([
        { key: [level], documentId: "inv1", branch: "main" },
      ]);
    }
    expect(callback).not.toHaveBeenCalled();
  });
  it("copies and freezes approved values and omits unselected fields in both forms", async () => {
    const capture = vi.fn(() => Promise.resolve(["LOW"]));
    const doc = {
      ...fixture({
        score: -0,
        items: [valid, valid, { ...valid, note: null }],
      }),
      header: {
        ...header,
        get revision() {
          throw new Error("private");
        },
      },
    };
    const seen: unknown[] = [];
    const inspect: ModelIndexOptions = {
      selectorExecutor: (request) => {
        seen.push(request.input);
        return capture();
      },
    };
    await projectModelIndex(bound(indexes.risk), doc, inspect);
    expect(seen).toEqual([{ score: 0 }, { score: 0 }]);
    seen.length = 0;
    await projectModelIndex(bound(indexes.review), doc, inspect);
    const input = seen[0] as {
      header: unknown;
      state: { global: { items: readonly object[] } };
    };
    expect(input.header).toEqual({
      ...header,
      createdAtUtcIso: "2024-04-03T12:00:00Z",
    });
    expect(Object.keys(input.state)).toEqual(["global"]);
    const { items } = input.state.global;
    expect(Object.keys(items[0])).toEqual(["amount", "id", "title"]);
    expect(items[0]).not.toBe(items[1]);
    expect(items[0]).not.toBe(valid);
    expect(items[2]).toHaveProperty("note", null);
    expect(Object.getPrototypeOf(items[0])).toBe(null);
    expect(Object.getPrototypeOf(input)).toBe(null);
    for (const record of [
      input,
      input.header,
      input.state.global,
      items,
      ...items,
    ])
      expect(Object.isFrozen(record)).toBe(true);
    const second = fixture({
      items: [
        { title: "Hardware", amount: 0, id: "x" },
        valid,
        { ...valid, note: null },
      ],
      score: 0,
    });
    await projectModelIndex(bound(indexes.review), second, inspect);
    expect(JSON.stringify(input)).toBe(JSON.stringify(seen[2]));
  });
  it("distinguishes null output from a nullable key and rejects divergent attempts", async () => {
    const plan = bound(indexes.nullable);
    for (const global of [{}, { note: null }]) {
      const produced = await projectModelIndex(plan, fixture(global), {
        selectorExecutor: ({ input }) => {
          expect(input).toEqual({ note: null });
          return Promise.resolve([null]);
        },
      });
      expect(produced.entries[0].key).toEqual([null]);
      expect(
        (await projectModelIndex(plan, fixture(global), result(null))).entries,
      ).toEqual([]);
    }
    let calls = 0;
    await expect(
      projectModelIndex(plan, fixture({}), {
        selectorExecutor: () => Promise.resolve([String(calls++)]),
      }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-SELECTOR" });
    const abort = new AbortController();
    await expect(
      projectModelIndex(plan, fixture({}), {
        signal: abort.signal,
        selectorExecutor: () => {
          abort.abort(new Error("cancelled"));
          return Promise.resolve(["late"]);
        },
      }),
    ).rejects.toThrow("cancelled");
  });
  it("rejects malformed declared inputs and forbidden descendants before evaluating selectors", async () => {
    const selectorExecutor = vi.fn(() => Promise.resolve(["LOW"]));
    const restrictions = [
      {
        documentType: "billing/invoice",
        version: 1,
        deny: [["state", "global", "items", "note"]],
      },
    ];
    const plan = bound(indexes.review);
    await expect(
      projectModelIndex(plan, fixture({ items: [], score: 0 }), {
        selectorExecutor,
        restrictions,
      }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-ACCESS" });
    const symbol = Symbol("extra");
    for (const bad of [
      [{ ...valid, [symbol]: 1 }],
      [{ ...valid, note: undefined }],
      [
        {
          ...valid,
          get note() {
            throw new Error("private");
          },
        },
      ],
      new Array(3),
      [null],
    ]) {
      await expect(
        projectModelIndex(plan, fixture({ items: bad, score: 0 }), {
          selectorExecutor,
        }),
      ).rejects.toMatchObject({ code: "PH-DM-INDEX-INPUT" });
    }
    await expect(
      projectModelIndex(plan, fixture({ items: [valid], score: 0 }), {
        selectorExecutor,
        limits: { items: 1 },
      }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
    expect(selectorExecutor).not.toHaveBeenCalled();
    await expect(
      projectModelIndex(bound(indexes.risk), fixture({ score: 0 }), {
        selectorExecutor,
        restrictions,
      }),
    ).resolves.toMatchObject({ entries: [{ key: ["LOW"] }] });
  });
  it("validates every result and identity before publishing any item", async () => {
    const plan = bound(indexes.items);
    const doc = fixture({ items: [valid] });
    const row = {
      id: ["x", "hardware"],
      key: ["Hardware"],
      value: { amount: 0, note: null },
    };
    const row2 = { ...row, id: ["x", "software"] };
    expect(
      (await projectModelIndex(plan, doc, result([row2, row]))).entries.map(
        (entry) => entry.itemId,
      ),
    ).toEqual([row.id, row2.id]);
    expect((await projectModelIndex(plan, doc, result([]))).entries).toEqual(
      [],
    );
    for (const bad of [
      row,
      { ...row, id: ["x"] },
      { ...row, id: ["x", ""] },
      { ...row, id: [4, "software"] },
    ]) {
      await expect(
        projectModelIndex(plan, doc, result([row, bad])),
      ).rejects.toMatchObject({ code: "PH-DM-INDEX-IDENTITY" });
    }
    for (const bad of [
      { ...row2, extra: 1 },
      { ...row2, key: [] },
      { ...row2, key: [null] },
      { ...row2, value: { amount: 0 } },
      { ...row2, value: { amount: "0", note: null } },
    ]) {
      await expect(
        projectModelIndex(plan, doc, result([row, bad])),
      ).rejects.toMatchObject({ code: "PH-DM-INDEX-SELECTOR" });
    }
    await expect(
      projectModelIndex(
        bound(indexes.risk),
        fixture({ score: 80 }),
        result(["HIGH"]),
      ),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-SELECTOR" });
  });
  it("rejects conflicting enum domains and forged metadata signatures even with recomputed digests", () => {
    const Conflict = ph.enum("RiskLevel", { values: ["HIGH", "LOW"] });
    const diagnostics = diagnosticsOf(() =>
      model.version({
        modules: [],
        indexes: ({ doc, index }) => ({
          a: index.compute({
            key: [Risk],
            inputs: { score: doc.state.global.score },
            revision: 1,
            select: () => ["LOW"],
          }),
          b: index.compute({
            key: [Conflict],
            inputs: { score: doc.state.global.score },
            revision: 1,
            select: () => ["LOW"],
          }),
        }),
      }),
    );
    expect(diagnostics[0].code).toBe("PH-DM-INDEX-SOURCE");
    const { planDigest: _, ...plan } = structuredClone(
      indexes.review,
    ) as IndexHandle & {
      selector: {
        signature: { types: { $header: { fields: Record<string, unknown> } } };
      };
    };
    plan.selector.signature.types.$header.fields.revision = {
      kind: "opaque",
      nullable: true,
    };
    expect(() =>
      validateModelIndex({ ...plan, planDigest: canonicalDigest(plan) }),
    ).toThrow();
  });
});

function invalidReturnTypes() {
  model.version({
    modules: [],
    indexes: ({ doc, index }) => {
      const inputs = { score: doc.state.global.score };
      const invalidEnum = {
        key: [Risk],
        revision: 1,
        inputs,
        select: () => ["HIGH"] as const,
      } as const;
      const numericId = {
        id: score,
        key: [text],
        revision: 1,
        inputs,
        select: () => [],
      } as const;
      const both = {
        key: [Risk],
        revision: 1,
        inputs,
        reads: ["header"],
        select: () => ["LOW"] as const,
      } as const;
      // @ts-expect-error Literal enum returns are checked against the domain.
      index.compute(invalidEnum);
      // @ts-expect-error An identity must be a string.
      index.computeMany(numericId);
      // @ts-expect-error Declare one input form.
      index.compute(both);
      return {
        byScore: index.compute({
          key: [score],
          revision: 2,
          reads: ["state.global"],
          select: (input) => {
            // @ts-expect-error Local state was not declared.
            void input.state.local;
            // @ts-expect-error The header was not declared.
            void input.header;
            // @ts-expect-error A nullable record member can be absent.
            const _value: string | null = input.state.global.note;
            // @ts-expect-error Selector inputs are deeply readonly.
            input.state.global.items[0].amount = 100;
            return [input.state.global.score];
          },
        }),
      };
    },
  });
}

void invalidReturnTypes;
