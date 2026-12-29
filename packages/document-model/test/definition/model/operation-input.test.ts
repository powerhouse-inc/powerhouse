import type { DocumentModelDefinition } from "@powerhousedao/shared/document-model";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  defineDocumentModel,
  materialize,
  ph,
  projectDocumentModelGraphQL,
} from "@powerhousedao/shared/definition";
import { codesOf, diagnosticsOf } from "../helpers/diagnostics.js";

const Status = ph.enum("Status", { values: ["OPEN", "DONE"] });
const Tag = ph.object("Tag", { fields: { id: ph.OID({ required: true }) } });
const Item = ph.object("Item", {
  fields: {
    id: ph.OID({ required: true, description: "The item's id." }),
    label: ph.String({ deprecated: "Use id." }),
  },
});
const Named = ph.interface("Named", { fields: { name: ph.String() } });
const AnyItem = ph.union("AnyItem", { members: [Item] });
const Address = ph.input("AddressInput", {
  fields: { city: ph.String({ required: true }) },
});

const model = defineDocumentModel({
  id: "test/inputs",
  name: "Inputs",
  description: "",
  extension: "inputs",
  version: 1,
  author: { name: "Powerhouse" },
  scopes: {
    global: {
      schema: ph.object("InputsState", { fields: { title: ph.String() } }),
      initialValue: { title: null },
    },
    local: {
      schema: ph.object("InputsLocalState", { fields: { note: ph.String() } }),
      initialValue: { note: null },
    },
  },
});

const graphqlOf = (definition: DocumentModelDefinition) =>
  projectDocumentModelGraphQL(definition, definition.specifications[0]);

const declare = (input: unknown) =>
  model.version({
    modules: [
      model.module("main", {
        operations: ({ global }) => ({
          addItem: global({ input, reduce() {} } as never),
        }),
      }),
    ],
  });

const refusal = (input: unknown) => diagnosticsOf(() => declare(input));

describe("an operation's input as an object of fields", () => {
  const fields = {
    id: Item.fields.id,
    status: ph.ref(Status, { defaultValue: "OPEN" }),
    tags: ph.list(ph.String({ required: true })),
    address: ph.ref(Address),
  };
  const note = { note: ph.String() };
  const operations = {
    plain: model.module("main", {
      operations: ({ global, local }) => ({
        addItem: global({
          input: fields,
          reduce(state, input) {
            state.title = `${input.id} ${input.address?.city}`;
          },
        }),
        setNote: local({
          input: { ...note },
          reduce(state, input) {
            state.note = input.note ?? null;
          },
        }),
        clear: global({ input: {}, reduce() {} }),
      }),
    }),
    wrapped: model.module("main", {
      operations: ({ global, local }) => ({
        addItem: global({
          input: ph.input({ fields }),
          reduce(state, input) {
            state.title = `${input.id} ${input.address?.city}`;
          },
        }),
        setNote: local({
          input: ph.input({ fields: note }),
          reduce(state, input) {
            state.note = input.note ?? null;
          },
        }),
        clear: global({ input: ph.input({ fields: {} }), reduce() {} }),
      }),
    }),
  };
  const plain = materialize(model.version({ modules: [operations.plain] }));
  const wrapped = materialize(model.version({ modules: [operations.wrapped] }));

  it("gives the stored model, definition and GraphQL schema that ph.input gives", () => {
    expect(plain.documentModel).toStrictEqual(wrapped.documentModel);
    expect(plain.definition).toStrictEqual(wrapped.definition);
    expect(graphqlOf(plain.definition)).toStrictEqual(
      graphqlOf(wrapped.definition),
    );
  });

  it("runs the reducer and checks the action's input", () => {
    const address = { city: "Lisbon" };
    const document = plain.reducer(
      plain.utils.createDocument(),
      plain.actions.addItem({ id: "1", address }),
    );
    expect(document.state.global.title).toBe("1 Lisbon");
    expect(
      plain.reducer(document, plain.actions.setNote({ note: "later" })).state
        .local.note,
    ).toBe("later");
    expect(() => plain.actions.addItem({ address } as never)).toThrow();
  });

  it("declares an operation without fields with {}", () => {
    expect(plain.actions.clear().input).toStrictEqual({});
  });

  it("takes fields named like the options of ph.input", () => {
    const { definition } = materialize(
      declare({ fields: ph.String(), description: ph.String() }),
    );
    const [operation] = definition.specifications[0].modules[0].operations;
    expect(operation.input?.name).toBe("AddItemInput");
  });
});

describe("an operation that leaves input out", () => {
  const clear = (withInput: boolean) =>
    materialize(
      model.version({
        modules: [
          model.module("main", {
            operations: ({ global }) => ({
              clear: global({
                ...(withInput && { input: {} }),
                reduce(state) {
                  state.title = null;
                },
              }),
            }),
          }),
        ],
      }),
    );
  const leftOut = clear(false);
  const empty = clear(true);

  it("is stored and served exactly as one with an empty input", () => {
    expect(leftOut.documentModel).toStrictEqual(empty.documentModel);
    expect(leftOut.definition).toStrictEqual(empty.definition);
    expect(leftOut.definition.formatVersion).toBe(1);
    expect(graphqlOf(leftOut.definition)).toStrictEqual(
      graphqlOf(empty.definition),
    );
    const [operation] =
      leftOut.definition.specifications[0].modules[0].operations;
    expect(operation.input).toMatchObject({ name: "ClearInput", fields: [] });
  });

  it("records {} and runs its reducer", () => {
    const document = leftOut.utils.createDocument({
      global: { title: "Shopping" },
    });
    const cleared = leftOut.reducer(document, leftOut.actions.clear());
    expect(cleared.state.global).toStrictEqual({ title: null });
    expect(cleared.operations.global.at(-1)?.action.input).toStrictEqual({});
    expect(leftOut.actions.clear(undefined).input).toStrictEqual({});
  });
});

describe("a mistake in an operation's input", () => {
  const path = ["module", "operations", "addItem", "input"];
  const notAnInput =
    "An operation's input must be a ph.input or an object of fields.";
  const literal =
    "Write the fields in an object literal, as in input: { id: ph.OID() }.";

  it.each([
    [
      undefined,
      "undefined",
      expect.stringContaining("circular import") as string,
    ],
    [
      Item,
      'the object type "Item"',
      "Pass the type's fields, as in input: Item.fields, or only the ones the operation takes.",
    ],
    [
      Named,
      'the interface type "Named"',
      "Pass the type's fields, as in input: Named.fields, or only the ones the operation takes.",
    ],
    [
      Status,
      'the enum type "Status"',
      "Put the type in a field, as in input: { value: ph.ref(Status) }.",
    ],
    [
      AnyItem,
      'the union type "AnyItem"',
      "An input can't hold a union. Pass the fields the operation takes, as in input: { id: ph.OID() }.",
    ],
    [
      ph.OID(),
      "one field",
      "Give the field a name, as in input: { id: ph.OID() }.",
    ],
    [null, "null", "Leave input out if the operation takes none."],
    [[ph.OID()], "array", literal],
    [ph.OID, "function", literal],
    ["id", "string", literal],
  ])("refuses a value that is not an object of fields: %#", (...row) => {
    const [input, received, repair] = row;
    expect(refusal(input)).toMatchObject([
      {
        code: "PH-DM-DECLARATION-INVALID",
        path,
        message: notAnInput,
        expected: "a ph.input, or an object of fields",
        received,
        repair,
      },
    ]);
  });

  it.each([
    [
      { fields: { id: ph.OID() } },
      "fields",
      "`fields` is an option of ph.input, and this is not a ph.input.",
      "Wrap the object, as in input: ph.input({ fields: { ... } }), or write the fields directly, as in input: { id: ph.OID() }.",
    ],
    [
      { description: "Adds an item.", id: ph.OID() },
      "description",
      "`description` is an option of ph.input, and this is not a ph.input.",
      "Describe the input with ph.input({ description, fields: { ... } }). A field named description is description: ph.String().",
    ],
    [
      { item: { id: ph.OID() } },
      "item",
      'Field "item" holds an object, and a field cannot declare its own fields.',
      'Declare the object as ph.input("NameInput", { fields: { ... } }) and use it with item: ph.ref(NameInput). For one value, call a scalar, as in item: ph.String({ required: true }).',
    ],
  ])("refuses a misplaced entry: %#", (input, field, message, repair) => {
    expect(refusal(input)).toMatchObject([
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: [...path, field],
        message,
        expected: "a field, such as ph.String()",
        repair,
      },
    ]);
  });

  it.each([
    ["an uncalled scalar", ph.Boolean, "PH-SCALAR-FACTORY-AS-FIELD"],
    ["a type without ph.ref", Status, "PH-DEF-TYPE-AS-FIELD"],
    ["a Zod schema", z.string(), "PH-DEF-FIELD-INVALID"],
  ])("names the operation and the field of %s", (_name, value, code) => {
    expect(codesOf(() => declare({ id: ph.OID(), done: value }))).toStrictEqual(
      [[code, "module.operations.addItem.input.done"]],
    );
  });

  it("refuses an object that is not a literal, as ph.input does", () => {
    expect(codesOf(() => declare(z.object({ id: z.string() })))).toStrictEqual([
      ["PH-DEF-OPTION-INVALID", "module.operations.addItem.input"],
    ]);
  });

  it.each([
    [
      "refers to an object type",
      ph.object("Tagged", { fields: { tag: ph.ref(Tag) } }),
      "PH-DM-TYPE-POSITION-INVALID",
      "tag",
    ],
    [
      "is required and deprecated",
      ph.object("Old", {
        fields: { code: ph.String({ required: true, deprecated: "Gone." }) },
      }),
      "PH-DEF-FIELD-OPTION-UNSUPPORTED",
      "code.deprecated",
    ],
  ])("refuses a type's fields when one %s", (_name, type, code, field) => {
    expect(codesOf(() => declare(type.fields))).toStrictEqual([
      [code, `modules.main.operations.addItem.input.fields.${field}`],
    ]);
  });

  it("reports every broken operation, and one that is not returned", () => {
    expect(
      codesOf(() =>
        model.module("main", {
          operations: ({ global }) => {
            global({ input: "unused", reduce() {} } as never);
            return {
              first: global({ input: Item, reduce() {} } as never),
              second: global({ input: null, reduce() {} } as never),
            };
          },
        }),
      ),
    ).toStrictEqual([
      ["PH-DM-DECLARATION-INVALID", "module.operations.first.input"],
      ["PH-DM-DECLARATION-INVALID", "module.operations.second.input"],
      ["PH-DM-DECLARATION-INVALID", "operations.input"],
    ]);
  });
});
