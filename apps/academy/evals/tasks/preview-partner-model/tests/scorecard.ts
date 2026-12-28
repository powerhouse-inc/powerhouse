import { defineDocumentModel, materialize, ph } from "document-model";

const fields = { score: ph.Int({ required: true }) };
const model = defineDocumentModel({
  id: "partner/scorecard",
  name: "Scorecard",
  description: "A partner reviewer’s score.",
  extension: ".scorecard",
  version: 1,
  author: { name: "Review team" },
  scopes: {
    global: {
      schema: ph.object("ScorecardState", { fields }),
      initialValue: { score: 0 },
    },
  },
});

const review = model.module("review", {
  operations: ({ global }) => ({
    rate: global({
      input: ph.input({ fields }),
      reduce(state, { score }) {
        state.score = score;
      },
    }),
  }),
});

export const Scorecard = materialize(model.version({ modules: [review] }));
