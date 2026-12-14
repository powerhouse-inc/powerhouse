import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type ActionOf,
  defineDocumentModel,
  materialize,
  type OperationErrorClass,
  ph,
} from "../../../src/definition/index.js";
import { deriveDefinitionId } from "../../../src/definition/compiler/identity.js";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const ItemNotFound = ph.error("ItemNotFound", {
  description: "No item has the given id.",
});
const ItemExists = ph.error("ItemExists", {
  code: "DUPLICATE_ITEM",
  template: "Item {id} exists",
});
const Unlisted = ph.error("Unlisted");

function context(id = "test/items") {
  return defineDocumentModel({
    id,
    name: "Items",
    description: "",
    extension: "itm",
    version: 1,
    author: { name: "Powerhouse" },
    scopes: {
      global: {
        schema: ph.object("ItemsState", {
          fields: {
            ids: ph.list(ph.String({ required: true }), { required: true }),
          },
        }),
        initialValue: { ids: [] },
      },
    },
  });
}

const input = () => ph.input({ fields: { id: ph.String({ required: true }) } });

function findItem(ids: readonly string[], id: string) {
  if (!ids.includes(id)) throw new ItemNotFound(`No item ${id}`);
}

const model = context();
const items = model.module("items", {
  operations: ({ global }) => ({
    addItem: global({
      input: input(),
      errors: [ItemExists],
      reduce(state, input, { errors }) {
        expectTypeOf(errors).toEqualTypeOf<{
          readonly ItemExists: typeof ItemExists;
        }>();
        if (state.ids.includes(input.id)) {
          throw new errors.ItemExists(`Item ${input.id} exists`);
        }
        if (input.id === "unlisted") throw new Unlisted();
        state.ids.push(input.id);
      },
    }),
    deleteItem: global({
      input: input(),
      errors: [ItemNotFound.describe("No item to delete has the given id.")],
      reduce(state, input, { errors }) {
        expect(errors.ItemNotFound).toBe(ItemNotFound);
        findItem(state.ids, input.id);
        state.ids.splice(state.ids.indexOf(input.id), 1);
      },
    }),
  }),
});
const tags = model.module("tags", {
  operations: ({ global }) => ({
    tagItem: global({
      input: input(),
      errors: [ItemNotFound, ItemExists],
      reduce(state, input) {
        findItem(state.ids, input.id);
      },
    }),
  }),
});
const Items = materialize(model.version({ modules: [items, tags] }));
const [itemsModule, tagsModule] = Items.definition.specifications[0]!.modules;

function errorsOf(moduleIndex: number, operationIndex: number) {
  return Items.definition.specifications[0]!.modules[moduleIndex]!.operations[
    operationIndex
  ]!.errors;
}

function errorId(moduleKey: string, operationKey: string, name: string) {
  const derived = deriveDefinitionId(
    {
      kind: "error",
      documentType: "test/items",
      moduleKey,
      operationKey,
      errorKey: name,
    },
    [],
  );
  if (!derived.ok) throw new Error("id derivation failed");
  return derived.id;
}

describe("the errors list", () => {
  it("stores one entry per operation that lists an error", () => {
    expect(errorsOf(0, 0)).toStrictEqual([
      {
        id: errorId("items", "addItem", "ItemExists"),
        key: "ItemExists",
        code: "DUPLICATE_ITEM",
        name: "ItemExists",
        description: null,
        template: "Item {id} exists",
      },
    ]);
    expect(errorsOf(0, 1)).toStrictEqual([
      {
        id: errorId("items", "deleteItem", "ItemNotFound"),
        key: "ItemNotFound",
        code: "ITEM_NOT_FOUND",
        name: "ItemNotFound",
        description: "No item to delete has the given id.",
        template: null,
      },
    ]);
    expect(
      errorsOf(1, 0).map(({ name, description }) => ({ name, description })),
    ).toStrictEqual([
      { name: "ItemNotFound", description: "No item has the given id." },
      { name: "ItemExists", description: null },
    ]);
    expect(itemsModule.name).toBe("items");
    expect(tagsModule.operations).toHaveLength(1);
  });

  it("derives the ids the record form derives for the same key", () => {
    const recordModel = context();
    const recordModule = recordModel.module("items", {
      operations: ({ global }) => ({
        addItem: global({
          input: input(),
          errors: { ItemExists: { code: "DUPLICATE_ITEM" } },
          reduce() {},
        }),
        deleteItem: global({
          input: input(),
          errors: { ItemNotFound: { code: "ITEM_NOT_FOUND" } },
          reduce() {},
        }),
      }),
    });
    const record = materialize(
      recordModel.version({ modules: [recordModule] }),
    );
    const recordIds =
      record.definition.specifications[0]!.modules[0]!.operations.map(
        (operation) => operation.errors.map(({ id }) => id),
      );
    expect(recordIds).toStrictEqual([
      errorsOf(0, 0).map(({ id }) => id),
      errorsOf(0, 1).map(({ id }) => id),
    ]);
  });

  it("serves the stored specification with the same errors", () => {
    const stored =
      Items.documentModel.global.specifications[0]!.modules[0]!.operations[1]!;
    expect(stored.errors).toStrictEqual([
      {
        id: errorId("items", "deleteItem", "ItemNotFound"),
        code: "ITEM_NOT_FOUND",
        name: "ItemNotFound",
        description: "No item to delete has the given id.",
        template: null,
      },
    ]);
  });
});

describe("a thrown declared error on base-reducer 2", () => {
  function dispatch(...actions: ActionOf<typeof Items>[]) {
    let document = Items.utils.createDocument();
    for (const action of actions) {
      document = Items.reducer(document, action, undefined, {
        protocolVersion: 2,
      });
    }
    return document.operations.global.at(-1);
  }

  it.each<[string, ActionOf<typeof Items>[], Record<string, unknown>]>([
    [
      "through ctx.errors",
      [Items.actions.addItem({ id: "a" }), Items.actions.addItem({ id: "a" })],
      {
        error: "Item a exists",
        errorName: "ItemExists",
        errorCode: "DUPLICATE_ITEM",
      },
    ],
    [
      "imported by a helper",
      [Items.actions.deleteItem({ id: "b" })],
      {
        error: "No item b",
        errorName: "ItemNotFound",
        errorCode: "ITEM_NOT_FOUND",
      },
    ],
    [
      "not listed by the operation",
      [Items.actions.addItem({ id: "unlisted" })],
      { error: "Unlisted", errorName: "Unlisted", errorCode: "UNLISTED" },
    ],
  ])("records the name and code, %s", (_label, actions, expected) => {
    const operation = dispatch(...actions);
    expect({
      error: operation?.error,
      errorName: operation?.errorName,
      errorCode: operation?.errorCode,
    }).toStrictEqual(expected);
  });

  it("matches the operation row with is()", () => {
    const operation = dispatch(Items.actions.deleteItem({ id: "b" }));
    expect(ItemNotFound.is(operation)).toBe(true);
    expect(ItemExists.is(operation)).toBe(false);
  });
});

describe("error names in a model version", () => {
  it("lets operations in different modules share one declaration", () => {
    expect(errorsOf(1, 0)[0]?.code).toBe(errorsOf(0, 1)[0]?.code);
  });

  it("lets two names share a code in different operations", () => {
    const model = context("test/shared-codes");
    const Missing = ph.error("Missing", { code: "ITEM_NOT_FOUND" });
    const module = model.module("items", {
      operations: ({ global }) => ({
        first: global({ input: input(), errors: [ItemNotFound], reduce() {} }),
        second: global({ input: input(), errors: [Missing], reduce() {} }),
      }),
    });
    expect(() => model.version({ modules: [module] })).not.toThrow();
  });

  it("lets other models and versions declare a name again", () => {
    const Other = ph.error("ItemNotFound", { code: "OTHER_MISSING" });
    const first = context("test/first");
    const second = context("test/second");
    for (const [model, ErrorClass] of [
      [first, ItemNotFound],
      [second, Other],
    ] as const) {
      const module = model.module("items", {
        operations: ({ global }) => ({
          op: global({ input: input(), errors: [ErrorClass], reduce() {} }),
        }),
      });
      expect(() => model.version({ modules: [module] })).not.toThrow();
    }
  });

  it("allows an error named like a type of the model", () => {
    const ItemsState = ph.error("ItemsState");
    const model = context("test/type-name");
    const module = model.module("items", {
      operations: ({ global }) => ({
        op: global({ input: input(), errors: [ItemsState], reduce() {} }),
      }),
    });
    expect(() => model.version({ modules: [module] })).not.toThrow();
  });
});

describe("errors list diagnostics", () => {
  function diagnose(
    operations: Record<string, unknown>,
    otherModule?: Record<string, unknown>,
  ) {
    const model = context("test/diagnostics");
    const moduleOf = (key: string, lists: Record<string, unknown>) =>
      model.module(key, {
        operations: ({ global }) =>
          Object.fromEntries(
            Object.entries(lists).map(([operationKey, errors]) => [
              operationKey,
              global({
                input: input(),
                errors: errors as never,
                reduce() {},
              }),
            ]),
          ),
      });
    const modules = [moduleOf("items", operations)];
    if (otherModule !== undefined)
      modules.push(moduleOf("orders", otherModule));
    return diagnosticsOf(() => model.version({ modules })).map(
      ({ code, path, received, related }) => ({
        code,
        path: path.join("."),
        received,
        related: related?.map((entry) => entry.path.join(".")),
      }),
    );
  }

  it("reports a class listed twice once", () => {
    expect(diagnose({ op: [ItemNotFound, ItemNotFound] })).toStrictEqual([
      {
        code: "PH-DM-DUPLICATE-NAME",
        path: "modules.0.operations.0.errors.1",
        received: "ItemNotFound",
        related: ["modules.0.operations.0.errors.0"],
      },
    ]);
    expect(
      diagnose({ op: [ItemNotFound, ItemNotFound.describe("Again.")] }).map(
        ({ code, path }) => [code, path],
      ),
    ).toStrictEqual([
      ["PH-DM-DUPLICATE-NAME", "modules.0.operations.0.errors.1"],
    ]);
  });

  it("reports two declarations of one name in a model version", () => {
    const Copy = ph.error("ItemNotFound", { code: "ORDER_ITEM_NOT_FOUND" });
    const diagnostics = diagnose({ first: [ItemNotFound] }, { second: [Copy] });
    expect(diagnostics).toStrictEqual([
      {
        code: "PH-DM-DUPLICATE-NAME",
        path: "modules.1.operations.0.errors.0",
        received: "ItemNotFound",
        related: ["modules.0.operations.0.errors.0"],
      },
    ]);
  });

  it("reports two declarations of one name in one operation as two declarations", () => {
    const Copy = ph.error("ItemNotFound", { code: "ORDER_ITEM_NOT_FOUND" });
    const model = context("test/one-operation");
    const module = model.module("items", {
      operations: ({ global }) => ({
        op: global({
          input: input(),
          errors: [ItemNotFound, Copy] as never,
          reduce() {},
        }),
      }),
    });
    const diagnostics = diagnosticsOf(() =>
      model.version({ modules: [module] }),
    );
    expect(diagnostics.map(({ code }) => code)).toStrictEqual([
      "PH-DM-DUPLICATE-NAME",
    ]);
    expect(diagnostics[0].message).toContain(
      "codes ITEM_NOT_FOUND and ORDER_ITEM_NOT_FOUND",
    );
  });

  it.each([
    [
      "the record form first",
      { first: { ItemNotFound: {} } },
      { second: [ItemNotFound] },
    ],
    [
      "ph.error first",
      { first: [ItemNotFound] },
      { second: { ItemNotFound: {} } },
    ],
  ])(
    "reports a name declared by ph.error and the record form, %s",
    (_label, first, second) => {
      expect(diagnose(first, second)).toStrictEqual([
        {
          code: "PH-DM-DUPLICATE-NAME",
          path:
            _label === "ph.error first"
              ? "modules.1.operations.0.errors.ItemNotFound"
              : "modules.1.operations.0.errors.0",
          received: "ItemNotFound",
          related: [
            _label === "ph.error first"
              ? "modules.0.operations.0.errors.0"
              : "modules.0.operations.0.errors.ItemNotFound",
          ],
        },
      ]);
    },
  );

  it("keeps record-form names shared across modules", () => {
    const model = context("test/record-names");
    const moduleOf = (key: string, code: string) =>
      model.module(key, {
        operations: ({ global }) => ({
          [`${key}Op`]: global({
            input: input(),
            errors: { ItemNotFound: { code } },
            reduce() {},
          }),
        }),
      });
    expect(() =>
      model.version({
        modules: [moduleOf("first", "A"), moduleOf("second", "B")],
      }),
    ).not.toThrow();
  });

  it("reports a later name clash behind a duplicate code", () => {
    const Alpha = ph.error("Alpha", { code: "SAME" });
    const Beta = ph.error("Beta", { code: "SAME" });
    const OtherBeta = ph.error("Beta", { code: "BETA_TWO" });
    expect(
      diagnose({ a: [Alpha, Beta] }, { b: [OtherBeta] }).map(
        ({ code, path }) => [code, path],
      ),
    ).toStrictEqual([
      ["PH-DM-DUPLICATE-ERROR-CODE", "modules.0.operations.0.errors.1"],
      ["PH-DM-DUPLICATE-NAME", "modules.1.operations.0.errors.0"],
    ]);
  });

  it("names duplicate package copies in the repair", () => {
    const Copy = ph.error("ItemNotFound");
    const model = context("test/copies");
    const module = model.module("items", {
      operations: ({ global }) => ({
        first: global({ input: input(), errors: [ItemNotFound], reduce() {} }),
        second: global({ input: input(), errors: [Copy], reduce() {} }),
      }),
    });
    const [diagnostic] = diagnosticsOf(() =>
      model.version({ modules: [module] }),
    );
    expect(diagnostic.message).toContain(
      "codes ITEM_NOT_FOUND and ITEM_NOT_FOUND",
    );
    expect(diagnostic.repair).toContain(
      "two copies of that package are installed",
    );
  });

  it("reports two errors of one operation that share a code", () => {
    const Missing = ph.error("Missing", { code: "ITEM_NOT_FOUND" });
    expect(diagnose({ op: [ItemNotFound, Missing] })).toStrictEqual([
      {
        code: "PH-DM-DUPLICATE-ERROR-CODE",
        path: "modules.0.operations.0.errors.1",
        received: "ITEM_NOT_FOUND",
        related: ["modules.0.operations.0.errors.0"],
      },
    ]);
  });

  it("refuses entries that are not ph.error classes or listings", () => {
    class Plain extends Error {}
    class Detailed extends ItemNotFound {}
    // oxlint-disable-next-line typescript/unbound-method -- a detached call is the case under test
    const detached = ItemNotFound.describe;
    const handWritten = { error: ItemNotFound, description: "Hand-written." };
    expect(
      diagnose({
        op: [
          Plain,
          Detailed,
          Detailed.describe("Subclass."),
          detached.call(undefined as never, "Detached."),
          handWritten,
          "ItemNotFound",
        ],
      }).map(({ code, path, received }) => ({ code, path, received })),
    ).toStrictEqual([
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: "modules.0.operations.0.errors.0",
        received: "function",
      },
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: "modules.0.operations.0.errors.1",
        received: "a subclass of a ph.error class",
      },
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: "modules.0.operations.0.errors.2",
        received: "a subclass of a ph.error class",
      },
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: "modules.0.operations.0.errors.3",
        received: "a describe() listing of undefined",
      },
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: "modules.0.operations.0.errors.4",
        received: "object",
      },
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: "modules.0.operations.0.errors.5",
        received: "string",
      },
    ]);
  });

  it("still accepts the record form", () => {
    const model = context("test/record");
    const module = model.module("items", {
      operations: ({ global }) => ({
        op: global({
          input: input(),
          errors: { LimitReached: { code: "LIMIT" } },
          reduce(_state, _input, ctx) {
            expectTypeOf(
              new ctx.errors.LimitReached().errorCode,
            ).toEqualTypeOf<"LIMIT">();
          },
        }),
      }),
    });
    expect(() => model.version({ modules: [module] })).not.toThrow();
  });
});

describe("the operation builder's types", () => {
  it("types ctx.errors from the list, with a described entry", () => {
    const model = context("test/types");
    model.module("items", {
      operations: ({ global }) => ({
        op: global({
          input: input(),
          errors: [ItemNotFound.describe("x"), ItemExists],
          reduce(_state, _input, { errors }) {
            expectTypeOf(errors.ItemNotFound).toEqualTypeOf<
              OperationErrorClass<"ItemNotFound", "ITEM_NOT_FOUND">
            >();
            expectTypeOf(
              new errors.ItemExists().errorCode,
            ).toEqualTypeOf<"DUPLICATE_ITEM">();
          },
        }),
      }),
    });
  });
});
