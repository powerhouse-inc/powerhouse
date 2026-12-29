import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { defineDocumentModel, materialize, ph } from "document-model";
import { describe, expect, it } from "vitest";
import { asSchemaFirst } from "./utils/declared-models.js";
import { hostFor, messages } from "./utils/document-model-host.js";

function shelfModel(): DocumentModelModule {
  const shelf = defineDocumentModel({
    id: "test/shelf",
    name: "Shelf",
    description: "",
    extension: "shelf",
    version: 1,
    author: { name: "Powerhouse" },
    scopes: {
      global: {
        schema: ph.object("ShelfState", {
          fields: {
            note: ph.String(),
            limit: ph.Int(),
            tags: ph.list(ph.String({ required: true }), { required: true }),
          },
        }),
        initialValue: { note: null, limit: null, tags: [] },
      },
    },
  });
  const Place = ph.input("PlaceInput", {
    fields: { room: ph.String({ required: true }) },
  });
  const main = shelf.module("main", {
    operations: ({ global }) => ({
      clear: global({
        reduce(state) {
          state.note = null;
        },
      }),
      setNote: global({
        input: { note: ph.String() },
        reduce(state, input) {
          state.note = input.note ?? null;
        },
      }),
      setLimit: global({
        input: { limit: ph.Int({ required: true, defaultValue: 10 }) },
        reduce(state, input) {
          state.limit = input.limit ?? null;
        },
      }),
      addTags: global({
        input: {
          tags: ph.list(ph.String({ required: true }), {
            required: true,
            defaultValue: ["new"],
          }),
        },
        reduce(state, input) {
          input.tags?.push("used");
          state.tags = input.tags ?? [];
        },
      }),
      move: global({ input: { place: ph.ref(Place) }, reduce() {} }),
      rename: global({
        input: { name: ph.String({ required: true }) },
        reduce() {},
      }),
    }),
  });
  return materialize(
    shelf.version({ modules: [main] }),
  ) as unknown as DocumentModelModule;
}

/** Older packages wrote the inputs an operation uses before its own. */
function helpersFirst(module: DocumentModelModule): DocumentModelModule {
  const documentModel = structuredClone(module.documentModel);
  for (const { operations } of documentModel.global.specifications[0].modules)
    for (const operation of operations)
      operation.schema = operation.schema!.split("\n\n").reverse().join("\n\n");
  return { ...module, documentModel };
}

const MODELS = [
  ["defined", shelfModel()],
  ["schema-first", helpersFirst(asSchemaFirst(shelfModel()))],
] as const;

async function recorded(
  module: DocumentModelModule,
  name: string,
  field: string,
  args: string,
  variable?: { type: string; values: Record<string, unknown> },
) {
  const host = hostFor(module);
  const result = await host.run(
    `mutation ${variable ? `($input: ${variable.type})` : ""} {
      ${name} { ${field}(documentIdOrSlug: "doc-1"${args}) { id } }
    }`,
    variable?.values,
  );
  return {
    errors: messages(result),
    input: host.document().operations.global.at(-1)?.action.input,
  };
}

describe.each(MODELS)("the operation input of a model %s", (_, model) => {
  it.each([
    ["clear", {}],
    ["setNote", {}],
    ["move", {}],
    ["setLimit", { limit: 10 }],
  ])("%s takes no input as {} and its defaults", async (field, input) => {
    for (const args of ["", ", input: {}"]) {
      expect(await recorded(model, "Shelf", field, args)).toEqual({
        errors: [],
        input,
      });
    }
  });

  it("stays required when a field is", async () => {
    const { errors, input } = await recorded(model, "Shelf", "rename", "");
    expect(errors).toEqual([
      expect.stringContaining(
        'argument "input" of type "Shelf_RenameInput!" is required',
      ),
    ]);
    expect(input).toBeUndefined();
  });
});

describe("an operation input that can be left out", () => {
  const model = shelfModel();

  it("is {} when the client leaves its variable unset", async () => {
    expect(
      await recorded(model, "Shelf", "setNote", ", input: $input", {
        type: "Shelf_SetNoteInput",
        values: {},
      }),
    ).toEqual({ errors: [], input: {} });
  });

  it("refuses null, written or in a variable", async () => {
    const written = await recorded(model, "Shelf", "clear", ", input: null");
    expect(written).toEqual({
      errors: [
        expect.stringContaining(
          'Expected value of type "Shelf_ClearInput!", found null',
        ),
      ],
      input: undefined,
    });
    const variable = await recorded(
      model,
      "Shelf",
      "clear",
      ", input: $input",
      {
        type: "Shelf_ClearInput",
        values: { input: null },
      },
    );
    expect(variable).toEqual({
      errors: [expect.stringContaining("must not be null")],
      input: undefined,
    });
  });

  it("gives each call its own default, which a reducer may change", async () => {
    const host = hostFor(model);
    const add = `mutation { Shelf { addTags(documentIdOrSlug: "doc-1") { id } } }`;
    expect(messages(await host.run(add))).toEqual([]);
    expect(messages(await host.run(add))).toEqual([]);
    const [first, second] = host.document().operations.global;
    expect(second.action.input).toEqual(first.action.input);
    expect(second.hash).toBe(first.hash);
  });
});
