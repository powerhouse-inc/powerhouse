import { defineDocumentModel, ph } from "document-model";

const PartCondition = ph.enum("PartCondition", {
  values: ["NEW", "REFURBISHED"],
});

const lineFields = {
  partCode: ph.String({ required: true }),
  quantity: ph.Int({ required: true }),
  condition: ph.ref(PartCondition, { required: true }),
};
const DeliveryLine = ph.object("DeliveryLine", { fields: lineFields });
export const DeliveryLineInput = ph.input("DeliveryLineInput", {
  fields: lineFields,
});

const Delivery = ph.object("Delivery", {
  fields: {
    number: ph.String({ required: true }),
    lines: ph.list(ph.ref(DeliveryLine, { required: true }), {
      required: true,
    }),
  },
});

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
        fields: {
          technician: ph.String(),
          deliveries: ph.list(ph.ref(Delivery, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { technician: null, deliveries: [] },
    },
  },
});
