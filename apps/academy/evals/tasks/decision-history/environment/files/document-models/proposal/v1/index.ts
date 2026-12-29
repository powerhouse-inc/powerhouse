import { defineDocumentModel, ph } from "document-model";

const model = defineDocumentModel({
  id: "project/proposal",
  name: "Proposal",
  description: "Grant review scores.",
  extension: ".proposal",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("ProposalState", {
        fields: { score: ph.Int({ required: true }) },
      }),
      initialValue: { score: 0 },
    },
  },
});

const InvalidScore = ph.error("InvalidScore", {
  description: "The submitted score is out of range.",
});
const review = model.module("review", {
  operations: ({ global }) => ({
    setScore: global({
      input: {
        score: ph.Int({ required: true }),
        note: ph.String({ required: true }),
      },
      errors: [InvalidScore],
      reduce(state, input, { errors }) {
        if (input.score < 0 || input.score > 100) {
          throw new errors.InvalidScore("Score must be between 0 and 100");
        }
        state.score = input.score;
      },
    }),
  }),
});

export const proposalV1 = model.version({ modules: [review] });
