import { defineDocumentModel, ph } from "document-model";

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
          title: ph.String({ required: true }),
          sections: ph.list(ph.String({ required: true }), { required: true }),
        },
      }),
      initialValue: {
        title: "Grant proposal",
        sections: ["summary", "impact", "costs"],
      },
    },
    local: {
      schema: ph.object("ProposalLocalState", {
        fields: { lastSection: ph.String() },
      }),
      initialValue: { lastSection: null },
    },
  },
});
