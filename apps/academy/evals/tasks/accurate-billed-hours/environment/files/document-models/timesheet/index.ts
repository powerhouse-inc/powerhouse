import { defineDocumentModel, materialize, ph } from "document-model";

const fields = {
  id: ph.OID({ required: true }),
  workDate: ph.String({ required: true }),
  minutes: ph.Int({ required: true }),
};
const entry = ph.object("TimeEntry", { fields });

const sheet = defineDocumentModel({
  id: "project/timesheet",
  name: "Timesheet",
  description: "One client's billable time.",
  extension: ".timesheet",
  version: 1,
  author: { name: "Billing" },
  scopes: {
    global: {
      schema: ph.object("TimesheetState", {
        fields: {
          entries: ph.list(ph.ref(entry, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { entries: [] },
    },
  },
});

const time = sheet.module("time", {
  operations: ({ global }) => ({
    addEntry: global({
      input: ph.input({ fields }),
      reduce(state, input) {
        if (state.entries.some((entry) => entry.id === input.id)) {
          throw new Error("This entry already exists.");
        }
        state.entries.push({ ...input });
      },
    }),
    correctMinutes: global({
      input: ph.input({ fields: { id: fields.id, minutes: fields.minutes } }),
      reduce(state, input) {
        const entry = state.entries.find((entry) => entry.id === input.id);
        if (!entry) throw new Error("No such entry.");
        entry.minutes = input.minutes;
      },
    }),
  }),
});

export const Timesheet = materialize(sheet.version({ modules: [time] }));
