import { defineDocumentModel, materialize, ph } from "document-model";

export const Item = ph.object("Item", {
  fields: { id: ph.OID({ required: true }), label: ph.String() },
});

const context = defineDocumentModel({
  id: "consumer/inputs",
  name: "Inputs",
  description: "",
  extension: "inputs",
  version: 1,
  author: { name: "Consumer" },
  scopes: {
    global: {
      schema: ph.object("InputsState", { fields: { title: ph.String() } }),
      initialValue: { title: null },
    },
  },
});

const main = context.module("main", {
  operations: ({ global }) => ({
    plain: global({
      input: { id: Item.fields.id, count: ph.Int(), tags: ph.list(ph.ID()) },
      reduce(state, input) {
        state.title = input.id;
      },
    }),
    wrapped: global({
      input: ph.input({
        fields: {
          id: Item.fields.id,
          count: ph.Int(),
          tags: ph.list(ph.ID()),
        },
      }),
      reduce(state, input) {
        state.title = input.id;
      },
    }),
    empty: global({ input: {}, reduce() {} }),
  }),
});

export const model = context;
export const Inputs = materialize(context.version({ modules: [main] }));
