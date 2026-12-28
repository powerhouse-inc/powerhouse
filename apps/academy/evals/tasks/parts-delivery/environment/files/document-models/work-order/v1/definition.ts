import { defineDocumentModel, ph } from "document-model";

export const workOrderModel = defineDocumentModel({
  id: "project/work-order",
  name: "Work Order",
  description: "",
  extension: ".work-order",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("WorkOrderState", {
        fields: { technician: ph.String() },
      }),
      initialValue: { technician: null },
    },
  },
});
