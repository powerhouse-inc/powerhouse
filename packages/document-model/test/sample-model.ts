import {
  defineDocumentModel,
  materialize,
  ph,
  stateReducerOf,
  type DocumentOf,
} from "../index.js";

const required = ph.String({ required: true });
const itemFields = { id: ph.ID({ required: true }), name: required };
const item = ph.object("SampleItem", { fields: itemFields });

const model = defineDocumentModel({
  id: "test/sample",
  name: "Sample",
  version: 1,
  extension: "sample",
  description: "A named list for testing document operations and replay.",
  author: { name: "Powerhouse" },
  scopes: {
    global: {
      schema: ph.object("SampleState", {
        fields: {
          name: required,
          description: required,
          items: ph.list(ph.ref(item, { required: true }), { required: true }),
        },
      }),
      initialValue: { name: "", description: "", items: [] },
    },
    local: { schema: null, initialValue: {} },
  },
});

const entries = model.module("entries", {
  operations: ({ global }) => ({
    setSampleName: global({
      input: ph.input({ fields: { name: required } }),
      reduce(state, input) {
        state.name = input.name;
      },
    }),
    setSampleDescription: global({
      input: ph.input({ fields: { description: required } }),
      reduce(state, input) {
        state.description = input.description;
      },
    }),
    addItem: global({
      input: ph.input({ fields: itemFields }),
      reduce(state, input) {
        if (state.items.some((entry) => entry.id === input.id)) {
          throw new Error(`Item "${input.id}" already exists`);
        }
        state.items.push({ id: input.id, name: input.name });
      },
    }),
    deleteItem: global({
      input: ph.input({ fields: { id: itemFields.id } }),
      reduce(state, input) {
        const index = state.items.findIndex((entry) => entry.id === input.id);
        if (index < 0) throw new Error(`Item "${input.id}" not found`);
        state.items.splice(index, 1);
      },
    }),
    clearItems: global({
      input: {},
      reduce(state) {
        state.items = [];
      },
    }),
    setItemName: global({
      input: ph.input({ fields: itemFields }),
      reduce(state, input) {
        const match = state.items.find((entry) => entry.id === input.id);
        if (!match) throw new Error(`Item "${input.id}" not found`);
        match.name = input.name;
      },
    }),
  }),
});

export const Sample = materialize(model.version({ modules: [entries] }));
export type SampleDocument = DocumentOf<typeof Sample>;
export type SampleState = SampleDocument["state"];
export const sampleStateReducer = stateReducerOf(Sample.reducer)!;
export const { addItem, setItemName, setSampleName, setSampleDescription } =
  Sample.actions;
