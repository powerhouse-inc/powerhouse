import { defineDocumentModel, ph } from "document-model";

const model = defineDocumentModel({
  id: "project/proposal",
  name: "Proposal",
  description: "Review a grant proposal.",
  extension: ".proposal",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("ProposalState", {
        fields: { approved: ph.Boolean({ required: true }) },
      }),
      initialValue: { approved: false },
    },
  },
});

const review = model.module("review", {
  operations: ({ global }) => ({
    approve: global({
      reduce(state) {
        state.approved = true;
      },
    }),
  }),
});

export const proposalV1 = model.version({ modules: [review] });
