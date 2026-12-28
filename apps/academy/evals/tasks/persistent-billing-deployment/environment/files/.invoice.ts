import { defineDocumentModel, ph } from "document-model";

const fields = {
  id: ph.OID({ required: true }),
  label: ph.String({ required: true }),
  cents: ph.Int({ required: true }),
};

const line = ph.object("InvoiceLine", { fields });
const invoice = defineDocumentModel({
  id: "billing/invoice",
  name: "Invoice",
  description: "Service lines in cents.",
  extension: ".invoice",
  version: 1,
  author: { name: "Billing", website: null },
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          lines: ph.list(ph.ref(line, { required: true }), { required: true }),
        },
      }),
      initialValue: { lines: [] },
    },
  },
});

const lines = invoice.module("lines", {
  operations: ({ global }) => ({
    addLine: global({
      input: ph.input({ fields }),
      reduce(state, input) {
        state.lines.push({
          id: input.id,
          label: input.label,
          cents: input.cents,
        });
      },
    }),
  }),
});

export const invoiceV1 = invoice.version({ modules: [lines] });
