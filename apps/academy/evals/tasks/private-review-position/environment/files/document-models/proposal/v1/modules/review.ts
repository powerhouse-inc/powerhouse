import { ph } from "document-model";
import { proposalModel } from "../definition.js";

export const proposalReview = proposalModel.module("review", {
  operations: ({ global }) => ({
    setTitle: global({
      input: { title: ph.String({ required: true }) },
      reduce(state, { title }) {
        state.title = title;
      },
    }),
  }),
});
