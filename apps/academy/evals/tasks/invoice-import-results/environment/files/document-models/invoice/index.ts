import { defineDocumentModel, materialize, ph } from "document-model";

const fields = {
  id: ph.OID({ required: true }),
  description: ph.String({ required: true }),
  quantity: ph.Int({ required: true }),
};
const lineItem = ph.object("LineItem", { fields });

const invoice = defineDocumentModel({
  id: "project/invoice",
  name: "Invoice",
  description: "Lines billed to a customer.",
  extension: ".invoice",
  version: 1,
  author: { name: "Billing" },
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          lines: ph.list(ph.ref(lineItem, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { lines: [] },
    },
  },
});

const billing = invoice.module("billing", {
  operations: ({ global }) => ({
    addLineItem: global({
      input: ph.input({ fields }),
      reduce(state, input) {
        if (state.lines.some((lineItem) => lineItem.id === input.id)) {
          throw new Error(`Line item ${input.id} already exists.`);
        }
        state.lines.push({ ...input });
      },
    }),
  }),
});

export const Invoice = materialize(invoice.version({ modules: [billing] }));
