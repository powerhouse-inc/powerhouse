import { defineDocumentModel, ph } from "document-model";

export const Answer = ph.object("Answer", {
  fields: {
    question: ph.String({ required: true }),
    text: ph.String({ required: true }),
  },
});

export const proposalModel = defineDocumentModel({
  id: "project/proposal",
  name: "Proposal",
  description: "",
  extension: ".proposal",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("ProposalState", {
        fields: {
          answers: ph.list(ph.ref(Answer, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { answers: [] },
    },
  },
});
