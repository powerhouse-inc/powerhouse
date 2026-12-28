import { defineDocumentModel, ph } from "document-model";

export const Line = ph.object("Line", {
  fields: { id: ph.OID({ required: true }), cents: ph.Int({ required: true }) },
});

export const invoiceModel = defineDocumentModel({
  id: "project/invoice",
  name: "Invoice",
  description: "",
  extension: ".invoice",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          lines: ph.list(ph.ref(Line, { required: true }), { required: true }),
        },
      }),
      initialValue: { lines: [] },
    },
  },
});
