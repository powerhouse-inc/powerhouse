import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
  type IndexKeyOf,
  type IndexHitOf,
  type IndexArgsOf,
  type IndexHandle,
} from "@powerhousedao/shared/definition";
import {
  validateModelIndex,
  modelIndexOverlaps,
  projectModelIndex,
} from "@powerhousedao/shared/definition/compiler/indexes/model/index";
import {
  canonicalDigest,
  canonicalJson,
} from "@powerhousedao/shared/definition/kernel/primitives";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  taskUpgradeManifest,
  taskV1Context,
  taskV2Context,
} from "../fixtures/family-model.js";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const Status = ph.enum("WorkflowStatus", {
  values: ["ACTIVE", { name: "INACTIVE", deprecated: "No longer used" }],
});
const Trigger = ph.object("Trigger", {
  fields: { connectionId: ph.PHID({ required: true }) },
});
const Step = ph.object("Step", {
  fields: {
    id: ph.String({ required: true }),
    name: ph.String(),
    piece: ph.String({ required: true }),
    action: ph.String({ required: true }),
  },
});
const WorkflowState = ph.object("WorkflowState", {
  fields: {
    status: ph.ref(Status, { required: true }),
    trigger: ph.ref(Trigger),
    name: ph.String({ required: true }),
    steps: ph.list(ph.ref(Step, { required: true }), { required: true }),
    then: ph.String(),
    as: ph.String(),
    toOperationNode: ph.Int(),
    tags: ph.list(ph.String()),
  },
});
const model = defineDocumentModel({
  name: "Workflow",
  id: "test/workflow",
  description: "",
  author: { name: "Test" },
  extension: "wf",
  version: 1,
  scopes: {
    global: {
      schema: WorkflowState,
      initialValue: {
        status: "ACTIVE",
        trigger: null,
        name: "",
        steps: [],
        then: null,
        as: null,
        toOperationNode: null,
        tags: [],
      },
    },
    local: {
      schema: ph.object("WorkflowLocalState", {
        fields: { favorite: ph.Boolean({ required: true }) },
      }),
      initialValue: { favorite: false },
    },
  },
});
const module = model.module("workflow", {
  operations: ({ global }) => ({
    rename: global({
      input: { name: ph.String({ required: true }) },
      reduce(state, input) {
        state.name = input.name;
      },
    }),
  }),
});
const without = model.version({ modules: [module] });
let calls = 0;
const version = model.version({
  modules: [module],
  indexes: ({ doc, index, eb }) => {
    calls++;
    const { global, local } = doc.state;
    const by = (value: typeof global.status) => index(value);
    return {
      byStatus: by(global.status),
      byRepeatedStatus: index([global.status, global.status]),
      sameStatus: index([global.status]).order([
        { direction: "asc", nulls: "skip" },
      ]),
      byOwner: index(global.trigger.connectionId),
      byStatusAndOwner: index([
        global.status,
        global.trigger.connectionId,
      ]).order(["desc", { nulls: "first" }]),
      byStatusAndName: index([global.status, global.name]),
      byRenamed: index(global.status)
        .include({ name: doc.header.name })
        .access({ scope: "drive", require: "read", audience: "test.read" }),
      byStep: index.each(global.steps, (step) => ({
        id: step.id,
        key: [step.piece, step.action],
        include: { name: step.name },
      })),
      byPiece: index.each(global.steps, (step) => ({ key: [step.piece] })),
      byFavorite: index([local.favorite, global.name]),
      byHiddenBranch: index(
        eb
          .case()
          .when(global.name, "=", "")
          .then(global.name)
          .else(
            eb
              .case()
              .when(local.favorite, "=", true)
              .then(doc.header.name)
              .else(global.name)
              .end(),
          )
          .end(),
      ),
      byProtocolNames: index([global.then, global.as, global.toOperationNode]),
    };
  },
});
const Workflow = materialize(version);
const { indexes } = Workflow;

describe("model index declarations", () => {
  it("runs once, retains literal types and leaves the definition and reducer intact", () => {
    const plain = materialize(without);
    const copy = materialize(version);
    expect(calls).toBe(1);
    expect(plain.indexes).toStrictEqual({});
    expect(Workflow.definition).toStrictEqual(plain.definition);
    expect(canonicalDigest(copy.definition)).toBe(
      canonicalDigest(plain.definition),
    );
    expect(copy.documentModel.global).toStrictEqual(plain.documentModel.global);
    expectTypeOf(Workflow.actions).toEqualTypeOf(plain.actions);
    expectTypeOf(Workflow.actions.rename)
      .parameter(0)
      .toMatchTypeOf<{ name: string }>();
    expectTypeOf<IndexKeyOf<typeof indexes.byStatus>>().toEqualTypeOf<
      readonly ["ACTIVE" | "INACTIVE"]
    >();
    expectTypeOf<IndexKeyOf<typeof indexes.byOwner>>().toEqualTypeOf<
      readonly [string]
    >();
    expectTypeOf<IndexKeyOf<typeof indexes.byStatusAndOwner>>().toEqualTypeOf<
      readonly ["ACTIVE" | "INACTIVE", string | null]
    >();
    expectTypeOf<IndexHitOf<typeof indexes.byStep>["value"]>().toEqualTypeOf<{
      readonly name: string | null;
    }>();
    expectTypeOf<
      IndexHitOf<typeof indexes.byStep>["itemId"]
    >().toEqualTypeOf<string>();
    expectTypeOf<IndexArgsOf<typeof indexes.byRenamed>>().toMatchTypeOf<{
      driveId: string;
      folderId?: string;
    }>();
    expectTypeOf<Record<never, never>>().not.toMatchTypeOf<
      IndexArgsOf<typeof indexes.byRenamed>
    >();
    expectTypeOf<
      "value" extends keyof IndexHitOf<typeof indexes.byPiece> ? true : false
    >().toEqualTypeOf<false>();
    expect(Object.isFrozen(indexes)).toBe(true);
    expect(Object.isFrozen(indexes.byStatus.key[0])).toBe(true);
    expect(indexes.byStatus.key[0]).toMatchObject({
      type: "test/workflow@1/WorkflowStatus",
      enumValues: ["ACTIVE", "INACTIVE"],
    });
    expect(indexes.byFavorite.scope).toBe("local");
    expect(indexes.byHiddenBranch.scope).toBe("local");
    expect(indexes.byStatus.scope).toBe("global");
    expect(indexes.byRenamed.access?.traversal).toBe("direct");
    expect(indexes.byStep.dependencies[0].paths).toEqual(
      ["action", "id", "name", "piece"].map((field) => [
        "state",
        "global",
        "steps",
        field,
      ]),
    );
    expect(modelIndexOverlaps(indexes)).toEqual([
      { shorter: "byStatus", longer: "sameStatus" },
      { shorter: "byStatus", longer: "byRepeatedStatus" },
      { shorter: "sameStatus", longer: "byRepeatedStatus" },
    ]);
  });
  it.each([
    { limits: { keyBytes: 100 }, length: 64 },
    { limits: { bytes: 180 }, length: 90 },
    { limits: undefined, length: 40000 },
  ])(
    "avoids suggesting a longer key that can exceed a size cap",
    async ({ limits, length }) => {
      const plans = materialize(
        model.version({
          modules: [module],
          indexes: ({ index, doc }) => {
            const name = doc.state.global.name;
            const single = index(name);
            const tuple = index([name, name]);
            return {
              short: limits ? single.limits(limits) : single,
              long: limits ? tuple.limits(limits) : tuple,
            };
          },
        }),
      ).indexes;
      const fixture = {
        header: { id: "d", branch: "main" },
        state: {
          document: { version: 1 },
          global: { name: "a".repeat(length) },
        },
      };
      expect(
        (await projectModelIndex(plans.short, fixture)).entries,
      ).toHaveLength(1);
      await expect(
        projectModelIndex(plans.long, fixture),
      ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
      expect(modelIndexOverlaps(plans)).toEqual([]);
    },
  );
  it("validates plain manifests and rejects a recomputed digest with altered semantics", () => {
    for (const handle of Object.values(indexes)) {
      const copy: unknown = JSON.parse(canonicalJson(handle));
      expect(() => validateModelIndex(copy, Workflow)).not.toThrow();
      expect(canonicalJson(copy)).not.toMatch(/"kind":"\w+Node"/u);
    }
    for (const change of [
      { scope: "global" },
      { dependencies: [] },
      { unknown: [] },
      { kind: "text" },
      { key: [] },
    ]) {
      const { planDigest: _, ...body } = indexes.byHiddenBranch;
      const changed = { ...body, ...change };
      expect(() =>
        validateModelIndex({
          ...changed,
          planDigest: canonicalDigest(changed),
        }),
      ).toThrow();
    }
    expect(() =>
      validateModelIndex({ ...indexes.byStep, name: "forged" }),
    ).toThrow();
    const read = () => {
      throw new Error("invoked");
    };
    expect(() =>
      validateModelIndex({
        ...indexes.byStep,
        get name() {
          return read();
        },
      }),
    ).toThrow(/digest/);
  });
  it("keeps each version pinned even when every module carries the family history", async () => {
    const one = taskV1Context.version({
      modules: [],
      indexes: ({ index, doc }) => ({
        byTask: index.each(doc.state.global.tasks, (task) => ({
          key: [task.completed],
          id: task.id,
        })),
      }),
    });
    const two = taskV2Context.version({
      modules: [],
      indexes: ({ index, doc }) => ({ byTitle: index(doc.state.global.title) }),
    });
    const family = materialize(
      defineDocumentModelFamily({
        versions: [one, two],
        upgradeManifest: taskUpgradeManifest,
      }),
    );
    const v1 = family.at(1),
      v2 = family.at(2);
    expectTypeOf<keyof typeof v1.indexes>().toEqualTypeOf<"byTask">();
    expectTypeOf<keyof typeof v2.indexes>().toEqualTypeOf<"byTitle">();
    expectTypeOf(v2.version).toEqualTypeOf<2>();
    expect(v1.definition.specifications).toHaveLength(2);
    expect(Object.keys(v2.indexes)).toEqual(["byTitle"]);
    expect(() => validateModelIndex(v1.indexes.byTask, v1)).not.toThrow();
    expect(() => validateModelIndex(v1.indexes.byTask, v2)).toThrow();
    for (const document of [{ version: 1 }, { version: 0 }, {}]) {
      const fixture = {
        header: { id: "1", branch: "dev" },
        state: { document, global: { tasks: [{ id: "x", completed: false }] } },
      };
      await expect(
        projectModelIndex(v1.indexes.byTask, fixture),
      ).resolves.toMatchObject({
        entries: [{ key: [false], branch: "dev", itemId: "x" }],
      });
      await expect(
        projectModelIndex(v2.indexes.byTitle, fixture),
      ).resolves.toEqual({
        entries: [],
        skipped: [
          { path: ["state", "document", "version"], reason: "outside-version" },
        ],
      });
    }
  });
  it("treats protocol names as ordinary schema fields", async () => {
    const fixture = {
      header: { id: "d", branch: "main" },
      state: {
        document: { version: 1 },
        global: { then: "then", as: "as", toOperationNode: 4 },
      },
    };
    expect(
      (await projectModelIndex(indexes.byProtocolNames, fixture)).entries[0]
        .key,
    ).toEqual(["then", "as", 4]);
  });

  it("distinguishes a direct field from an explicit computed key in diagnostics", () => {
    const diagnostic = (declaration: (name: unknown) => unknown) =>
      diagnosticsOf(() =>
        model.version({
          modules: [],
          indexes: ({ index, doc }) => ({
            byName: index(declaration(doc.state.global.name) as never),
          }),
        }),
      )[0];
    const missing = diagnostic((name) => ({ key: [name] }));
    expect(missing).toMatchObject({
      code: "PH-DM-INDEX-INPUT",
      path: ["version", "indexes", "expression"],
    });
    expect(missing.repair).toContain("index(doc.");
    expect(missing.repair).toContain("index({ key:");
    expect(diagnostic((name) => ({ expression: name })).path).toEqual([
      "version",
      "indexes",
      "key",
    ]);
    const invalid = diagnostic((name) => ({
      key: [ph.String(), name],
      expression: [name, name],
    }));
    expect(invalid).toMatchObject({
      code: "PH-DM-INDEX-INPUT",
      path: ["version", "indexes", "key", 1],
    });
    expect(invalid.repair).toContain("ph.String()");
    const repaired = materialize(
      model.version({
        modules: [],
        indexes: ({ index, doc }) => ({
          direct: index(doc.header.name),
          explicit: index({ key: [ph.String()], expression: doc.header.name }),
        }),
      }),
    ).indexes;
    expect(repaired.direct.key[0].codec).toBe("text-v1");
    expect(repaired.explicit.key[0].codec).toBe("text-v1");
  });

  it("refuses foreign tokens, unstable references and unsupported options", () => {
    let captured: unknown;
    model.version({
      modules: [],
      indexes: ({ index, doc }) => {
        captured = index(doc.header.id);
        return {};
      },
    });
    type Row = { name: unknown; id: unknown };
    type UncheckedDeclaration = {
      index: {
        (field: unknown): {
          order(options: unknown): unknown;
          access(options: unknown): unknown;
        };
        each(list: unknown, bind: (item: Row) => unknown): unknown;
      };
      doc: {
        header: { revision: unknown };
        state: {
          auth: unknown;
          global: {
            status: unknown;
            name: unknown;
            steps: readonly Row[];
            trigger: unknown;
          };
        };
      };
    };
    function issue(
      callback: (context: UncheckedDeclaration) => unknown,
      code: string,
    ) {
      const diagnostics = diagnosticsOf(() =>
        model.version({ modules: [], indexes: callback as never }),
      );
      expect(diagnostics[0]).toMatchObject({
        code: "PH-DM-INDEX-" + code,
      });
      expect(diagnostics[0].repair).toEqual(expect.any(String));
    }
    issue(() => ({ a: captured }), "REFERENCE");
    issue(
      () => ({
        get unused() {
          throw new Error("accessor");
        },
      }),
      "REFERENCE",
    );
    issue(() => [captured], "REFERENCE");
    issue(() => ({ constructor: captured }), "NAME");
    issue(({ index, doc }) => ({ bad: index(doc.header.revision) }), "PATH");
    issue(({ index, doc }) => ({ bad: index(doc.state.auth) }), "PATH");
    issue(
      ({ index, doc }) => ({ bad: index(doc.state.global.steps[0].id) }),
      "PATH",
    );
    issue(
      ({ index, doc }) => ({ bad: index(doc.state.global.trigger) }),
      "PATH",
    );
    issue(
      ({ index, doc }) => ({
        bad: index(doc.state.global.status).order(["asc", "desc"]),
      }),
      "ORDER",
    );
    const repeated = diagnosticsOf(() =>
      model.version({
        modules: [],
        indexes: ({ index, doc }) => ({
          bad: index(doc.state.global.status).order([
            { enumOrder: ["ACTIVE", "ACTIVE"] },
          ]),
        }),
      }),
    )[0];
    expect(repeated).toMatchObject({
      code: "PH-DM-INDEX-ORDER",
      received: "ACTIVE",
    });
    expect(repeated.path.slice(-5)).toEqual([
      "bad",
      "order",
      0,
      "enumOrder",
      1,
    ]);
    expect(repeated.repair).toContain("INACTIVE");
    issue(
      ({ index, doc }) => ({
        bad: index(doc.state.global.status).order([{ other: true }]),
      }),
      "ORDER",
    );
    issue(
      ({ index, doc }) => ({
        bad: index(doc.state.global.name).access({ scope: "drive" }),
      }),
      "ACCESS",
    );
    issue(
      ({ index, doc }) => ({
        bad: index.each(doc.state.global.steps, (s) => ({
          key: [s.name],
          include: { id: s.id },
        })),
      }),
      "IDENTITY",
    );
    issue(
      ({ index, doc }) => ({
        bad: index.each(doc.state.global.steps, (s) => ({
          key: [s.name],
          id: s.id,
          include: { id: s.id },
        })),
      }),
      "IDENTITY",
    );
    issue(
      ({ index, doc }) => ({
        bad: index.each(doc.state.global.steps, (s) => ({
          key: [s.name],
          id: s.name,
        })),
      }),
      "IDENTITY",
    );
    issue(({ index, doc }) => {
      let previous: unknown;
      index.each(doc.state.global.steps, (s) => {
        previous = s.name;
        return { key: [s.name] };
      });
      return { bad: index(previous) };
    }, "REFERENCE");
  });
});

function typeFailures(handle: IndexHandle) {
  // @ts-expect-error A plain handle cannot provide declaration-time reference metadata.
  model.version({ modules: [], indexes: () => ({ bad: handle }) });
  taskV1Context.version({
    modules: [],
    indexes: ({ index, doc, eb }) => {
      // @ts-expect-error A text function cannot assert a finite enum domain.
      eb.fn<"HIGHER" | "LOW">("lower", [doc.header.name]);
      // @ts-expect-error No local scope on v1.
      index(doc.state.local);
      // @ts-expect-error No title on v1.
      index(doc.state.global.title);
      // @ts-expect-error Lists must bind their items.
      index(doc.state.global.tasks);
      // @ts-expect-error Array positions are unstable.
      index(doc.state.global.tasks[0]);
      // @ts-expect-error Order arity follows the key.
      index([doc.header.name, doc.header.branch]).order(["desc"]);
      // @ts-expect-error A document header excludes revision clocks.
      index(doc.header.lastModifiedAtUtcIso);
      return {};
    },
  });
}
void typeFailures;
