import { ph } from "document-model";
import { timesheetModel } from "../definition.js";

export const timesheetEntries = timesheetModel.module("entries", {
  operations: ({ global, local }) => ({
    setMinutes: global({
      input: { minutes: ph.Int({ required: true }) },
      reduce(state, { minutes }) {
        state.tuesdayMinutes = minutes;
      },
    }),
    setView: local({
      input: { view: ph.String({ required: true }) },
      reduce(state, { view }) {
        state.view = view;
      },
    }),
  }),
});
