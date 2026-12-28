import { ph } from "document-model";
import { proposalModel } from "../definition.js";

export const proposalReview = proposalModel.module("review", {
  operations: ({ global, local }) => ({
    setTitle: global({
      input: { title: ph.String({ required: true }) },
      reduce(state, { title }) {
        state.title = title;
      },
    }),
    setLastSection: local({
      input: { sectionId: ph.String({ required: true }) },
      reduce(state, { sectionId }) {
        state.lastSection = sectionId;
      },
    }),
    clearLastSection: local({
      reduce(state) {
        state.lastSection = null;
      },
    }),
  }),
});
