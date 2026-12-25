import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { defineDocumentModel, materialize, ph } from "document-model";
import { describe, expect, it } from "vitest";
import {
  formatActionFailures,
  operationSchemaSlice,
  validateActions,
} from "../src/tools/index.js";
import { Ledger } from "./fixtures/declared-model-package/document-models/ledger.js";

const ledger = Ledger as unknown as DocumentModelModule;

describe("validateActions on a defineDocumentModel model", () => {
  it("builds actions from their action types", () => {
    const { actions, failures } = validateActions(ledger, [
      { type: "SET_TITLE", input: { title: "Q3" } },
      { type: "ADD_AMOUNT", input: { amount: 5 } },
      { type: "SET_NOTE", input: { note: "draft" } },
      { type: "SET_NOTE", input: { note: "x" }, scope: "global" },
      { type: "ADD_AMOUNT", input: { amount: "five" } },
    ]);
    expect(
      actions.map(({ type, scope, input }) => ({ type, scope, input })),
    ).toEqual([
      { type: "SET_TITLE", scope: "global", input: { title: "Q3" } },
      { type: "ADD_AMOUNT", scope: "global", input: { amount: 5 } },
      { type: "SET_NOTE", scope: "local", input: { note: "draft" } },
    ]);
    expect(failures).toEqual([
      {
        index: 3,
        type: "SET_NOTE",
        code: "INVALID_ACTION",
        errors: [`scope "global" does not match the operation's scope "local"`],
      },
      {
        index: 4,
        type: "ADD_AMOUNT",
        code: "INVALID_ACTION",
        errors: ["amount: expected number, received string"],
      },
    ]);
  });

  it("allows only the action types in allowedActionTypes", () => {
    const allowedBy = (allowed: string) =>
      validateActions(ledger, [{ type: "SET_TITLE", input: { title: "x" } }], {
        allowedActionTypes: [allowed],
      }).failures;
    expect(allowedBy("SET_TITLE")).toEqual([]);
    expect(allowedBy("ADD_AMOUNT")).toEqual([
      {
        index: 0,
        type: "SET_TITLE",
        code: "FORBIDDEN",
        errors: ["not an allowed action type (allowed: ADD_AMOUNT)"],
      },
    ]);
  });

  it("suggests action types for an unknown one", () => {
    const { failures } = validateActions(ledger, [
      { type: "SET_TITEL", input: {} },
    ]);
    expect(formatActionFailures(failures, ledger)).toBe(
      `1 action failed:
  [0] SET_TITEL: unknown action type

Did you mean: SET_TITLE, SET_NOTE, SET_NAME?
Valid action types for test/ledger:
  SET_TITLE, ADD_AMOUNT, SET_NOTE, SET_NAME, SET_PREFERRED_EDITOR, UNDO, REDO, NOOP`,
    );
  });

  it("shows the input schema of a shape failure sent by action type", () => {
    const { failures } = validateActions(ledger, [
      { type: "SET_TITLE", input: {} },
    ]);
    expect(formatActionFailures(failures, ledger)).toContain(
      "Input schema for SET_TITLE:\ninput SetTitleInput {\n  title: String!\n}\n",
    );
  });
});

describe("validateActions on a module without a usable definition", () => {
  const failuresOf = (module: DocumentModelModule) =>
    validateActions(module, [{ type: "SET_TITLE", input: { title: "x" } }])
      .failures;

  const unwalkable: {
    specifications: { types: { fields?: { type: unknown }[] }[] }[];
  } = structuredClone((ledger as { definition?: unknown }).definition) as never;
  const cyclic: Record<string, unknown> = { kind: "list", required: false };
  cyclic.item = cyclic;
  unwalkable.specifications[0].types.find(
    (type) => type.fields !== undefined,
  )!.fields![0].type = cyclic;

  it.each([
    ["removed", undefined],
    ["one it cannot walk", unwalkable],
  ])(
    "finds the action type in the stored model once the module's definition is %s",
    (_, definition) => {
      const module: DocumentModelModule & { definition?: unknown } = {
        ...ledger,
      };
      expect(failuresOf(module)).toEqual([]);
      module.definition = definition;
      expect(failuresOf(module)).toEqual([]);
    },
  );
});

describe("validateActions on one version of a family", () => {
  // Each version's module carries every specification of the family.
  const later = structuredClone(ledger.documentModel);
  const [first] = later.global.specifications;
  const second = structuredClone(first);
  second.version = 2;
  for (const { operations } of second.modules)
    for (const operation of operations)
      if (operation.name === "SET_NOTE") operation.scope = "global";
  later.global.specifications.push(second);

  it.each([
    [1, "local"],
    [undefined, "global"],
  ])("takes the scope from version %s", (version, scope) => {
    const module: DocumentModelModule & { definition?: unknown } = {
      ...ledger,
      version,
      documentModel: later,
      definition: undefined,
    };
    expect(operationSchemaSlice(module, "SET_NOTE").scope).toBe(scope);
  });
});

// `defineDocumentModel` refuses an operation named `noop`. Older packages hold
// some, so this renames `bump` in a compiled model.
describe("a model operation whose action type is a base action's", () => {
  const counter = defineDocumentModel({
    id: "test/counter",
    name: "Counter",
    description: "",
    extension: "counter",
    version: 1,
    author: { name: "Powerhouse" },
    scopes: {
      global: {
        schema: ph.object("CounterState", {
          fields: { total: ph.Int({ required: true }) },
        }),
        initialValue: { total: 0 },
      },
      local: { schema: null, initialValue: {} },
    },
  });
  const counters = counter.module("counters", {
    operations: ({ global }) => ({
      bump: global({
        input: ph.input({ fields: { amount: ph.Int({ required: true }) } }),
        reduce(state, input) {
          state.total += input.amount;
        },
      }),
    }),
  });
  const compiled = materialize(counter.version({ modules: [counters] }));
  const renamed = <T>(value: T) =>
    JSON.parse(
      JSON.stringify(value)
        .replaceAll("BUMP", "NOOP")
        .replaceAll("Bump", "Noop")
        .replaceAll("bump", "noop"),
    ) as T;
  const model = {
    ...compiled,
    documentModel: renamed(compiled.documentModel),
    definition: renamed(compiled.definition),
    actions: {
      ...compiled.actions,
      noop: (input: { amount: number }) => ({
        ...compiled.actions.bump(input),
        type: "NOOP",
      }),
    },
  } as unknown as DocumentModelModule;

  it("builds NOOP from the model's own creator, keeping its input", () => {
    const { actions, failures } = validateActions(model, [
      { type: "NOOP", input: { amount: 2 } },
      { type: "NOOP", input: {} },
    ]);
    expect(
      actions.map(({ type, scope, input }) => ({ type, scope, input })),
    ).toEqual([{ type: "NOOP", scope: "global", input: { amount: 2 } }]);
    expect(failures).toEqual([
      {
        index: 1,
        type: "NOOP",
        code: "INVALID_ACTION",
        errors: ["amount: expected number, received undefined"],
      },
    ]);
  });

  it("describes NOOP with the model's input schema", () => {
    expect(operationSchemaSlice(model, "NOOP")).toEqual({
      name: "NOOP",
      module: "counters",
      scope: "global",
      schema: "input NoopInput {\n  amount: Int!\n}\n",
    });
  });

  it("keeps the base NOOP for a model without one", () => {
    const { actions } = validateActions(ledger, [{ type: "NOOP", input: {} }]);
    expect(actions.map(({ type, input }) => ({ type, input }))).toEqual([
      { type: "NOOP", input: {} },
    ]);
  });
});
