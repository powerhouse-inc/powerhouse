import { ph } from "document-model";
import { workOrderModel } from "../definition.js";

export const workOrderService = workOrderModel.module("service", {
  operations: ({ global }) => ({
    assignWork: global({
      input: { task: ph.String({ required: true }) },
      reduce(state, { task }) {
        state.task = task;
      },
    }),
    addCompletionNote: global({
      input: { text: ph.String({ required: true }) },
      reduce(state, { text }) {
        state.notes.push(text);
      },
    }),
  }),
});
