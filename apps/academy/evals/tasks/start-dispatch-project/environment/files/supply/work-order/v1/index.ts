import { defineDocumentModel, ph } from "document-model";

const order = defineDocumentModel({
  id: "depot/work-order",
  name: "Work Order",
  description: "Field service assignments.",
  extension: ".phd",
  version: 1,
  author: { name: "Dispatch", website: null },
  scopes: {
    global: {
      schema: ph.object("WorkOrderState", {
        fields: { technician: ph.String({ required: true }) },
      }),
      initialValue: { technician: "" },
    },
  },
});

const dispatch = order.module("dispatch", {
  operations: ({ global }) => ({
    assignTechnician: global({
      input: ph.input({
        fields: { technician: ph.String({ required: true }) },
      }),
      reduce(state, { technician }) {
        state.technician = technician;
      },
    }),
  }),
});

export const workOrderV1 = order.version({ modules: [dispatch] });
