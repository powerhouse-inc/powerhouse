import { defineDocumentModel, materialize, ph } from "document-model";

const fields = { appointment: ph.String({ required: true }) };
const model = defineDocumentModel({
  id: "project/work-order",
  name: "Work Order",
  description: "The dispatch schedule for a service call.",
  extension: ".work-order",
  version: 1,
  author: { name: "Dispatch" },
  scopes: {
    global: {
      schema: ph.object("WorkOrderState", { fields }),
      initialValue: { appointment: "" },
    },
  },
});

const dispatch = model.module("dispatch", {
  operations: ({ global }) => ({
    reschedule: global({
      input: ph.input({ fields }),
      reduce(state, input) {
        state.appointment = input.appointment;
      },
    }),
  }),
});

export const WorkOrder = materialize(model.version({ modules: [dispatch] }));
