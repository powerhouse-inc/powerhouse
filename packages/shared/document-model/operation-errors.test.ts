import { describe, expect, it } from "vitest";
import { listOperationErrors } from "./operation-errors.js";
import type {
  ModuleSpecification,
  OperationErrorSpecification,
  OperationSpecification,
} from "./types.js";

function error(
  fields: Partial<OperationErrorSpecification>,
): OperationErrorSpecification {
  return {
    id: "id",
    name: null,
    code: null,
    description: null,
    template: null,
    ...fields,
  };
}

function operation(
  name: string | null,
  errors: OperationErrorSpecification[],
): OperationSpecification {
  return {
    id: "op",
    name,
    errors,
    description: null,
    examples: [],
    reducer: null,
    schema: null,
    template: null,
    scope: "global",
  };
}

function module(
  name: string,
  operations: OperationSpecification[],
): ModuleSpecification {
  return { id: name, name, description: null, operations };
}

const specification = {
  modules: [
    module("items", [
      operation("ADD_ITEM", [
        error({
          name: "ItemExists",
          code: "DUPLICATE_ITEM",
          description: "An item has this id.",
        }),
      ]),
      operation("DELETE_ITEM", [
        error({ name: "ItemNotFound", code: "ITEM_NOT_FOUND" }),
        error({ name: "item locked", code: "  ", description: "" }),
        error({ name: "", code: "UNNAMED" }),
      ]),
      operation(null, [error({ name: "Orphan", code: "ORPHAN" })]),
    ]),
    module("orders", [
      operation("CANCEL_ORDER", [
        error({
          name: "ItemNotFound",
          code: " ITEM_NOT_FOUND ",
          description: "No order line has the given item.",
          template: "Item {id}",
        }),
      ]),
    ]),
  ],
};

describe("listOperationErrors", () => {
  it("lists each operation's errors in spec order, as a reducer reports them", () => {
    expect(listOperationErrors(specification)).toStrictEqual([
      {
        module: "items",
        operation: "ADD_ITEM",
        name: "ItemExists",
        code: "DUPLICATE_ITEM",
        description: "An item has this id.",
        template: null,
      },
      {
        module: "items",
        operation: "DELETE_ITEM",
        name: "ItemNotFound",
        code: "ITEM_NOT_FOUND",
        description: null,
        template: null,
      },
      {
        module: "items",
        operation: "DELETE_ITEM",
        name: "ItemLocked",
        code: "ItemLocked",
        description: null,
        template: null,
      },
      {
        module: "orders",
        operation: "CANCEL_ORDER",
        name: "ItemNotFound",
        code: "ITEM_NOT_FOUND",
        description: "No order line has the given item.",
        template: "Item {id}",
      },
    ]);
  });

  it("lists one operation's errors", () => {
    expect(
      listOperationErrors(specification, "CANCEL_ORDER").map(
        ({ name, description }) => [name, description],
      ),
    ).toStrictEqual([["ItemNotFound", "No order line has the given item."]]);
    expect(listOperationErrors(specification, "MISSING")).toStrictEqual([]);
  });

  it("reads a malformed stored error list as no errors, or the errors it can read", () => {
    const malformed = (errors: unknown) => ({
      modules: [
        module("items", [
          operation("ADD_ITEM", errors as OperationErrorSpecification[]),
        ]),
      ],
    });

    expect(listOperationErrors(malformed(undefined))).toStrictEqual([]);
    expect(listOperationErrors(malformed(null))).toStrictEqual([]);
    expect(
      listOperationErrors(
        malformed([
          null,
          "ItemExists",
          { name: "ItemExists", code: 42, description: 7 },
          { name: 3, code: "NUMBER_NAME" },
        ]),
      ),
    ).toStrictEqual([
      {
        module: "items",
        operation: "ADD_ITEM",
        name: "ItemExists",
        code: "ItemExists",
        description: null,
        template: null,
      },
    ]);
  });
});
