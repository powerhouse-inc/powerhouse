import { describe, expect, expectTypeOf, it } from "vitest";
import {
  defineDocumentModel,
  materialize,
  ph,
  projectModelIndex,
  validateModelIndex,
  type IndexKeyOf,
  type ModelIndexLimits,
} from "@powerhousedao/shared/definition";
import { previewIndex } from "document-model/tooling";
import { canonicalDigest } from "@powerhousedao/shared/definition/kernel/primitives";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const text = ph.String({ required: true });
const model = defineDocumentModel({
  name: "Order",
  id: "test/order",
  description: "",
  extension: "ord",
  version: 1,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("OrderState", {
        fields: { name: text, tags: ph.list(text, { required: true }) },
      }),
      initialValue: { name: "", tags: [] },
    },
  },
});
const limits = {
  items: 30,
  rows: 8,
  bytes: 2048,
  keyBytes: 128,
  defaultPageSize: 2,
  maxPageSize: 4,
  maxQueryBytes: 2048,
  maxTimeoutMs: 1500,
  maxCursors: 20,
  maxCursorBytes: 4096,
  maxPinnedSnapshots: 0,
  snapshotLifetimeMs: 0,
} satisfies Required<ModelIndexLimits>;

function compile(options: ModelIndexLimits) {
  return materialize(
    model.version({
      modules: [],
      indexes: ({ doc, index, eb }) => {
        const field = doc.state.global.name;
        const byName = index(field)
          .limits(options)
          .where(eb(field, "!=", ""))
          .include({ name: field })
          .order([{ direction: "asc" }]);
        return {
          byName,
          byTag: index.each(doc.state.global.tags).limits({ items: 5 }),
          byInput: index
            .compute({
              key: [text],
              inputs: { name: field },
              revision: 1,
              select: ({ name }) => [name],
            })
            .limits({ rows: 1 }),
          unbounded: index(field),
        };
      },
    }),
  );
}

describe("per-model resource limits", () => {
  it.each(["rows", "items", "keyBytes", "bytes"] as const)(
    "applies the strictest %s cap before returning any entries",
    async (key) => {
      const capped = (n: number) =>
        materialize(
          model.version({
            modules: [],
            indexes: ({ doc, index }) => ({
              byTag: index.each(doc.state.global.tags).limits({ [key]: n }),
            }),
          }),
        ).indexes.byTag;
      const input = {
        header: { id: "order", branch: "main" },
        state: {
          document: { version: 1 },
          global: { tags: ["orange", "blue"] },
        },
      };
      const loose = { limits: { [key]: 2048 } };
      const tight = { limits: { [key]: 1 } };
      const plan = capped(1);
      const relaxed = capped(2048);
      const limited = { code: "PH-DM-INDEX-LIMIT" };
      await expect(projectModelIndex(plan, input)).rejects.toMatchObject(
        limited,
      );
      await expect(projectModelIndex(plan, input, loose)).rejects.toMatchObject(
        limited,
      );
      await expect(
        projectModelIndex(relaxed, input, tight),
      ).rejects.toMatchObject(limited);
      await expect(
        projectModelIndex(relaxed, input, { limits: { [key]: 0 } }),
      ).rejects.toMatchObject(limited);
      expect(
        (await projectModelIndex(relaxed, input, loose)).entries,
      ).toHaveLength(2);
      const preview = await previewIndex(plan, input);
      expect(preview.status).toBe("invalid");
      expect(preview.diagnostics[0]).toMatchObject(limited);
      expect(preview).not.toHaveProperty("entries");
    },
  );
  it("preserves key inference and carries every cap through serialization and validation", () => {
    const options = { ...limits };
    const module = compile(options);
    options.rows = 900;
    const { byName, byTag, byInput, unbounded } = module.indexes;
    expectTypeOf<IndexKeyOf<typeof byName>>().toEqualTypeOf<
      readonly [string]
    >();
    expectTypeOf<IndexKeyOf<typeof byTag>>().toEqualTypeOf<readonly [string]>();
    expectTypeOf<IndexKeyOf<typeof byInput>>().toEqualTypeOf<
      readonly [string]
    >();
    expect(byName.limits).toEqual(limits);
    expect(Object.isFrozen(byName.limits)).toBe(true);
    expect(byTag.limits).toEqual({ items: 5 });
    expect(byInput.limits).toEqual({ rows: 1 });
    expect(unbounded).not.toHaveProperty("limits");
    for (const plan of Object.values(module.indexes)) {
      const copy: unknown = JSON.parse(JSON.stringify(plan));
      validateModelIndex(copy, module);
    }
    expect(compile(options).indexes.byName.planDigest).not.toEqual(
      byName.planDigest,
    );
  });

  it("snapshots declarations before the callback can mutate them and rejects duplicate declarations", () => {
    const options = { rows: 3 };
    const module = materialize(
      model.version({
        modules: [],
        indexes: ({ doc, index }) => {
          const byName = index(doc.state.global.name).limits(options);
          options.rows = 0;
          return { byName };
        },
      }),
    );
    expect(module.indexes.byName.limits).toEqual({ rows: 3 });
    const errors = diagnosticsOf(() =>
      model.version({
        modules: [],
        indexes: ({ doc, index }) => ({
          byName: index(doc.state.global.name)
            .limits({ rows: 1 })
            .limits({ items: 5 }),
        }),
      }),
    );
    expect(errors[0]).toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
  });

  it("refuses misspellings in declarations, inherited fields and accessors without invoking them", () => {
    let reads = 0;
    const invalid = [
      {},
      null,
      undefined,
      [],
      { rows: 1, maxRows: 2 },
      { maxTimeMs: 3 },
      Object.create({ items: 5 }) as unknown,
      { [Symbol("unknown")]: 1, rows: 2 },
      {
        get rows() {
          reads++;
          return 1;
        },
      },
      ...Object.keys(limits)
        .filter(
          (key) => !["snapshotLifetimeMs", "maxPinnedSnapshots"].includes(key),
        )
        .map((key) => ({ [key]: 0 })),
      ...[
        -1,
        1.25,
        NaN,
        Infinity,
        Number.MAX_SAFE_INTEGER + 1,
        "1",
        true,
        undefined,
      ].map((rows) => ({ rows })),
      { snapshotLifetimeMs: -1 },
      { maxPinnedSnapshots: -1 },
    ];
    for (const options of invalid) {
      const [diagnostic] = diagnosticsOf(() =>
        compile(options as ModelIndexLimits),
      );
      expect(diagnostic).toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
      expect(diagnostic.path).toContain("limits");
    }
    expect(reads).toEqual(0);
    expect(() =>
      compile({
        rows: 3,
        // @ts-expect-error Unknown plan limits must also fail during authoring.
        maxTimeMs: 2,
      }),
    ).toThrow();
  });

  it("rejects malformed imported caps even if their content digest matches", () => {
    const { planDigest: _, ...body } = compile(limits).indexes.byName;
    for (const caps of [
      { maxQueryBytes: 0 },
      { maxRows: 2 },
      { items: 1, rows: -1 },
    ]) {
      const changed = { ...body, limits: caps };
      expect(() =>
        validateModelIndex({
          ...changed,
          planDigest: canonicalDigest(changed),
        }),
      ).toThrowError(expect.objectContaining({ code: "PH-DM-INDEX-LIMIT" }));
    }
  });
});
