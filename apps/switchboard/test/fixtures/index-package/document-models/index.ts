import { defineDocumentModel, materialize, ph } from "document-model";

const status = ph.enum("InvoiceStatus", { values: ["DRAFT", "SENT", "PAID"] });
const model = defineDocumentModel({
  id: "acme/invoice",
  name: "Invoice",
  description: "Invoice",
  extension: ".inv",
  version: 1,
  author: { name: "Acme" },
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: { status: ph.ref(status, { required: true }) },
      }),
      initialValue: { status: "SENT" },
    },
  },
});
export const InvoiceV1 = materialize(
  model.version({
    modules: [],
    indexes: ({ doc, index }) => ({ byStatus: index(doc.state.global.status) }),
  }),
);
