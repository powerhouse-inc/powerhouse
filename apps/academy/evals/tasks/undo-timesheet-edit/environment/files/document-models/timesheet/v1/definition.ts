import { defineDocumentModel, ph } from "document-model";

export const timesheetModel = defineDocumentModel({
  id: "project/timesheet",
  name: "Timesheet",
  description: "",
  extension: ".timesheet",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("TimesheetState", {
        fields: { tuesdayMinutes: ph.Int({ required: true }) },
      }),
      initialValue: { tuesdayMinutes: 0 },
    },
    local: {
      schema: ph.object("TimesheetLocalState", {
        fields: { view: ph.String({ required: true }) },
      }),
      initialValue: { view: "week" },
    },
  },
});
