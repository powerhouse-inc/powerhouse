import { defineDocumentModel, materialize, ph } from "document-model";

const fields = {
  title: ph.String({ required: true }),
  summary: ph.String({ required: true }),
};

const proposal = defineDocumentModel({
  id: "project/proposal",
  name: "Proposal",
  description: "A private grant application.",
  extension: ".proposal",
  version: 1,
  author: { name: "Grants" },
  scopes: {
    global: {
      schema: ph.object("ProposalState", { fields }),
      initialValue: { title: "", summary: "" },
    },
  },
});

const submissions = proposal.module("submissions", {
  operations: ({ global }) => ({
    submitProposal: global({
      input: ph.input({ fields }),
      reduce(state, input) {
        state.title = input.title;
        state.summary = input.summary;
      },
    }),
  }),
});

export const Proposal = materialize(
  proposal.version({ modules: [submissions] }),
);
