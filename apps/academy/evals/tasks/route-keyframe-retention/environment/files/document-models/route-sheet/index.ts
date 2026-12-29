import { defineDocumentModel, materialize, ph } from "document-model";

const fields = { stop: ph.String({ required: true }) };
const model = defineDocumentModel({
  id: "project/route-sheet",
  name: "Route Sheet",
  description: "The current stop on a route.",
  extension: ".route-sheet",
  version: 1,
  author: { name: "Dispatch" },
  scopes: {
    global: {
      schema: ph.object("RouteSheetState", { fields }),
      initialValue: { stop: "" },
    },
  },
});

const dispatch = model.module("dispatch", {
  operations: ({ global }) => ({
    updateStop: global({
      input: ph.input({ fields }),
      reduce(state, input) {
        state.stop = input.stop;
      },
    }),
  }),
});

export const RouteSheet = materialize(model.version({ modules: [dispatch] }));
