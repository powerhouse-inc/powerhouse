import { constantCase, pascalCase } from "change-case";
import { GraphQLError } from "graphql";
import { describe, expect, it } from "vitest";
import { ph } from "../../../src/definition/index.js";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const ItemNotFound = ph.error("ItemNotFound", {
  description: "No item has the given id.",
});
const ItemExists = ph.error("ItemExists", { code: "DUPLICATE_ITEM" });

function refusal(run: () => unknown) {
  const [diagnostic] = diagnosticsOf(run);
  return {
    code: diagnostic.code,
    path: diagnostic.path,
    received: diagnostic.received,
  };
}

describe("ph.error names", () => {
  it.each([
    ["itemNotFound"],
    ["HTTPError"],
    ["Item_Not_Found"],
    ["__ItemNotFound"],
    ["_ItemNotFound"],
    ["Item-Not-Found"],
    ["Ítem"],
    ["Ítem"],
    [""],
  ])("refuses %j", (name) => {
    expect(refusal(() => ph.error(name))).toStrictEqual({
      code: "PH-DEF-NAME-INVALID",
      path: ["name"],
      received: name,
    });
  });

  it("accepts exactly the GraphQL names change-case's pascalCase leaves unchanged", () => {
    const alphabet = ["A", "B", "a", "b", "1", "_"];
    let names = [""];
    const all: string[] = [];
    for (let length = 1; length <= 4; length += 1) {
      names = names.flatMap((prefix) => alphabet.map((c) => prefix + c));
      all.push(...names);
    }
    const disagreements = all.filter((name) => {
      let accepted = true;
      try {
        ph.error(name);
      } catch {
        accepted = false;
      }
      const expected =
        /^[_A-Za-z][_0-9A-Za-z]*$/.test(name) &&
        !name.startsWith("__") &&
        pascalCase(name) === name;
      return accepted !== expected;
    });
    expect(all).toHaveLength(1554);
    expect(disagreements).toStrictEqual([]);
  });

  it("refuses a name that is not a string", () => {
    expect(refusal(() => ph.error(42 as unknown as string))).toMatchObject({
      code: "PH-DEF-NAME-INVALID",
      received: "number",
    });
  });

  it.each([["error"], ["typeError"], ["object"]])(
    "does not suggest a reserved name for %j",
    (name) => {
      const [diagnostic] = diagnosticsOf(() => ph.error(name));
      expect(diagnostic.repair).not.toContain("Rename");
    },
  );

  it("suggests the PascalCase spelling", () => {
    const [diagnostic] = diagnosticsOf(() => ph.error("HTTPError"));
    expect(diagnostic.repair).toBe('Rename the error to "HttpError".');
  });

  it.each([
    "Error",
    "Object",
    "AggregateError",
    "EvalError",
    "RangeError",
    "ReferenceError",
    "SuppressedError",
    "SyntaxError",
    "TypeError",
  ])("refuses the reserved name %s", (name) => {
    expect(refusal(() => ph.error(name))).toStrictEqual({
      code: "PH-DEF-NAME-INVALID",
      path: ["name"],
      received: name,
    });
  });

  it("accepts a name that ends in Error or holds digits", () => {
    expect(ph.error("ItemNotFoundError").name).toBe("ItemNotFoundError");
    expect(ph.error("Item2Found").name).toBe("Item2Found");
  });
});

describe("ph.error codes", () => {
  it("derives an omitted code from the name and keeps a trailing Error", () => {
    expect(ItemNotFound.errorCode).toBe("ITEM_NOT_FOUND");
    expect(ph.error("ItemNotFoundError").errorCode).toBe(
      "ITEM_NOT_FOUND_ERROR",
    );
    expect(ph.error("Item2Found").errorCode).toBe("ITEM2_FOUND");
    expect(ph.error("X").errorCode).toBe("X");
    expect(ph.error("ItemNotFound", { code: undefined }).errorCode).toBe(
      "ITEM_NOT_FOUND",
    );
  });

  it("derives the same code as change-case for every accepted name", () => {
    const parts = ["Item", "Not", "Found", "V2", "X", "Ab3", "Q", "Line"];
    let checked = 0;
    for (const first of parts) {
      for (const second of ["", ...parts]) {
        for (const third of ["", ...parts]) {
          const name = `${first}${second}${third}`;
          let ErrorClass;
          try {
            ErrorClass = ph.error(name);
          } catch {
            continue;
          }
          expect(ErrorClass.errorCode).toBe(constantCase(name));
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(400);
  });

  it("keeps an explicit SCREAMING_SNAKE_CASE code", () => {
    expect(ItemExists.errorCode).toBe("DUPLICATE_ITEM");
    expect(ph.error("A", { code: "A1_B2" }).errorCode).toBe("A1_B2");
  });

  it.each([
    "",
    "ItemNotFound",
    "item_not_found",
    "404_NOT_FOUND",
    "_ITEM",
    "ITEM_",
    "ITEM__NOT_FOUND",
    "ITEM-NOT-FOUND",
    " ITEM_NOT_FOUND",
    "ITEM.NOT_FOUND",
    "ÍTEM_NOT_FOUND",
  ])("refuses the code %j", (code) => {
    const widened: string = code;
    expect(
      refusal(() => ph.error("ItemNotFound", { code: widened })),
    ).toStrictEqual({
      code: "PH-DEF-ERROR-CODE-INVALID",
      path: ["options", "code"],
      received: code,
    });
  });

  it("refuses a code that is not a string, and names the derived code", () => {
    const [diagnostic] = diagnosticsOf(() =>
      ph.error("ItemNotFound", { code: null as unknown as string }),
    );
    expect(diagnostic).toMatchObject({
      code: "PH-DEF-ERROR-CODE-INVALID",
      received: "null",
    });
    expect(diagnostic.repair).toContain('"ITEM_NOT_FOUND"');
  });

  it("refuses an unknown option and a description that is not a string", () => {
    expect(
      refusal(() =>
        ph.error("ItemNotFound", { name: "Other" } as unknown as {
          description: string;
        }),
      ),
    ).toMatchObject({ code: "PH-DEF-OPTION-INVALID", received: "name" });
    expect(
      refusal(() =>
        ph.error("ItemNotFound", { description: 1 as unknown as string }),
      ),
    ).toMatchObject({
      code: "PH-DEF-OPTION-INVALID",
      path: ["options", "description"],
    });
  });
});

describe("ph.error instances", () => {
  it("are Error instances named by the declaration", () => {
    const error = new ItemNotFound("No item 7");
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ItemNotFound);
    expect(error.name).toBe("ItemNotFound");
    expect(Object.hasOwn(error, "name")).toBe(false);
    expect(ItemNotFound.name).toBe("ItemNotFound");
    expect(String(error)).toBe("ItemNotFound: No item 7");
    expect(error.errorCode).toBe("ITEM_NOT_FOUND");
  });

  it.each([[undefined], [""], ["  \t"]])(
    "fall back to the name for the message %j",
    (message) => {
      expect(new ItemNotFound(message).message).toBe("ItemNotFound");
    },
  );

  it("pass a cause through ErrorOptions without storing it elsewhere", () => {
    const cause = new Error("db");
    const error = new ItemNotFound("No item", { cause });
    expect(error.cause).toBe(cause);
    expect(JSON.stringify(error)).toBe('{"errorCode":"ITEM_NOT_FOUND"}');
  });

  it("have a lazy extensions object per instance", () => {
    const first = new ItemNotFound();
    const second = new ItemNotFound();
    expect(first.extensions).toStrictEqual({
      code: "ITEM_NOT_FOUND",
      errorName: "ItemNotFound",
    });
    expect(first.extensions).toBe(first.extensions);
    expect(first.extensions).not.toBe(second.extensions);
    first.extensions.documentId = "d1";
    expect(first.extensions.documentId).toBe("d1");
    expect(second.extensions).not.toHaveProperty("documentId");
  });

  it("merge an assigned extensions object and keep code and errorName", () => {
    const error = new ItemNotFound();
    const extensions = error.extensions;
    error.extensions = { http: { status: 404 }, code: "OTHER" };
    expect(error.extensions).toBe(extensions);
    expect(error.extensions).toStrictEqual({
      code: "ITEM_NOT_FOUND",
      errorName: "ItemNotFound",
      http: { status: 404 },
    });
    Object.assign(error, { extensions: { retry: false } });
    expect(error.extensions.retry).toBe(false);
  });

  it("leave extensions out of spreads and JSON", () => {
    const error = new ItemNotFound();
    void error.extensions;
    expect({ ...error }).toStrictEqual({ errorCode: "ITEM_NOT_FOUND" });
    expect(JSON.stringify(error)).not.toContain("extensions");
  });

  it("give a frozen instance its extensions", () => {
    const error = Object.freeze(new ItemNotFound());
    expect(error.extensions.code).toBe("ITEM_NOT_FOUND");
  });

  it("copy extensions into a GraphQL error", () => {
    const error = new ItemNotFound("No item 7");
    error.extensions.documentId = "d1";
    const graphQLError = new GraphQLError(error.message, {
      originalError: error,
    });
    expect(graphQLError.extensions).toStrictEqual({
      code: "ITEM_NOT_FOUND",
      errorName: "ItemNotFound",
      documentId: "d1",
    });
  });
});

describe("ph.error classes", () => {
  it("are frozen, with a frozen static code", () => {
    expect(Object.isFrozen(ItemNotFound)).toBe(true);
    expect(() => {
      (ItemNotFound as { errorCode: string }).errorCode = "OTHER";
    }).toThrow(TypeError);
    expect(() => {
      (ItemNotFound as unknown as { is: unknown }).is = () => true;
    }).toThrow(TypeError);
    expect(ItemNotFound.errorCode).toBe("ITEM_NOT_FOUND");
  });

  it("can be subclassed, and a subclass instance reports the declared error", () => {
    class Detailed extends ItemNotFound {}
    const error = new Detailed("x");
    expect(error.name).toBe("ItemNotFound");
    expect(error.errorCode).toBe("ITEM_NOT_FOUND");
    expect(ItemNotFound.is(error)).toBe(true);
  });

  it("record their declaration under their own registry key", () => {
    const registry = (globalThis as Record<symbol, unknown>)[
      Symbol.for("powerhouse.document-model.operation-errors.v1")
    ] as { declarations: WeakMap<object, unknown> };
    expect(registry.declarations.get(ItemNotFound)).toStrictEqual({
      name: "ItemNotFound",
      code: "ITEM_NOT_FOUND",
      description: "No item has the given id.",
      template: null,
    });
    const descriptors = (globalThis as Record<symbol, object>)[
      Symbol.for("powerhouse.document-model.descriptors.v1")
    ];
    expect(Object.keys(descriptors)).not.toContain("declarations");
  });
});

describe("is()", () => {
  const thrown = new ItemNotFound("No item 7");

  it.each<[string, unknown, boolean]>([
    ["a thrown instance", thrown, true],
    [
      "an operation row",
      { errorCode: "ITEM_NOT_FOUND", errorName: "ItemNotFound", error: "x" },
      true,
    ],
    ["a legacy row without a name", { errorCode: "ITEM_NOT_FOUND" }, true],
    [
      "a thrown legacy instance, which reports the name Error",
      Object.assign(new Error("x"), { errorCode: "ITEM_NOT_FOUND" }),
      true,
    ],
    [
      "a thrown generated-class instance, named by its constructor",
      new (class ItemNotFound extends Error {
        errorCode = "ITEM_NOT_FOUND";
      })("x"),
      true,
    ],
    [
      "another generated class with the same code",
      new (class ItemMissing extends Error {
        errorCode = "ITEM_NOT_FOUND";
      })("x"),
      false,
    ],
    [
      "a row whose recorded name is Error",
      { errorCode: "ITEM_NOT_FOUND", errorName: "Error" },
      false,
    ],
    [
      "a row with another name",
      { errorCode: "ITEM_NOT_FOUND", errorName: "ItemMissing" },
      false,
    ],
    [
      "a job outcome",
      { kind: "reducer-error", code: "ITEM_NOT_FOUND", name: "ItemNotFound" },
      true,
    ],
    [
      "a job outcome with another name",
      { kind: "reducer-error", code: "ITEM_NOT_FOUND", name: "Other" },
      false,
    ],
    [
      "a job outcome without a code",
      { kind: "reducer-error", message: "x" },
      false,
    ],
    ["a denied outcome", { kind: "denied", reason: "no" }, false],
    [
      "a GraphQL error",
      new GraphQLError("x", {
        extensions: { code: "ITEM_NOT_FOUND", errorName: "ItemNotFound" },
      }),
      true,
    ],
    [
      "a GraphQL response error",
      {
        message: "x",
        extensions: { code: "ITEM_NOT_FOUND", errorName: "ItemNotFound" },
      },
      true,
    ],
    [
      "a host GraphQL error with the same code",
      { message: "x", extensions: { code: "ITEM_NOT_FOUND" } },
      false,
    ],
    ["another error's instance", new ItemExists(), false],
    ["a row of another code", { errorCode: "DUPLICATE_ITEM" }, false],
    ["a row with a null code", { errorCode: null, errorName: null }, false],
    ["a structured clone of an instance", structuredClone(thrown), false],
    ["a plain Error", new Error("ITEM_NOT_FOUND"), false],
    ["null", null, false],
    ["a string", "ITEM_NOT_FOUND", false],
  ])("on %s is %s", (_label, value, expected) => {
    expect(ItemNotFound.is(value)).toBe(expected);
  });

  it("works detached, as a filter", () => {
    const rows = [{ errorCode: "ITEM_NOT_FOUND" }, { errorCode: "OTHER" }];
    expect(rows.filter(ItemNotFound.is)).toHaveLength(1);
  });

  it("tells apart errors that share a code by their name", () => {
    const TierNotFound = ph.error("TierNotFound");
    const PlanTierNotFound = ph.error("PlanTierNotFound", {
      code: "TIER_NOT_FOUND",
    });
    const outcome = {
      kind: "reducer-error",
      code: "TIER_NOT_FOUND",
      name: "PlanTierNotFound",
    };
    expect(TierNotFound.is(outcome)).toBe(false);
    expect(PlanTierNotFound.is(outcome)).toBe(true);
  });
});

describe("describe()", () => {
  it("returns a frozen listing and leaves the class frozen", () => {
    const listing = ItemNotFound.describe("No item to delete has the id.");
    expect(listing).toStrictEqual({
      error: ItemNotFound,
      description: "No item to delete has the id.",
    });
    expect(Object.isFrozen(listing)).toBe(true);
    expect(Object.isFrozen(ItemNotFound)).toBe(true);
    expect(() => new (listing as unknown as new () => unknown)()).toThrow(
      TypeError,
    );
  });

  it.each([[""], ["   "]])("refuses blank wording %j", (wording) => {
    expect(refusal(() => ItemNotFound.describe(wording))).toStrictEqual({
      code: "PH-DEF-OPTION-INVALID",
      path: ["description"],
      received: JSON.stringify(wording),
    });
  });

  it("refuses wording that is not a string", () => {
    expect(
      refusal(() => ItemNotFound.describe(undefined as unknown as string)),
    ).toMatchObject({
      code: "PH-DEF-OPTION-INVALID",
      path: ["description"],
      received: "undefined",
    });
  });
});
