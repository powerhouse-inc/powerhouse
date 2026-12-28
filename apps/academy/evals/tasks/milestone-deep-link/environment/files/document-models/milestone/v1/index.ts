import { defineDocumentModel, ph } from "document-model";

const model = defineDocumentModel({
  id: "project/milestone",
  name: "Milestone",
  description: "Delivery date for one project.",
  extension: ".milestone",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("MilestoneState", {
        fields: { dueDate: ph.String({ required: true }) },
      }),
      initialValue: { dueDate: "" },
    },
  },
});

const schedule = model.module("schedule", {
  operations: ({ global }) => ({
    setDueDate: global({
      input: { dueDate: ph.String({ required: true }) },
      reduce(state, input) {
        state.dueDate = input.dueDate;
      },
    }),
  }),
});

export const milestoneV1 = model.version({ modules: [schedule] });
