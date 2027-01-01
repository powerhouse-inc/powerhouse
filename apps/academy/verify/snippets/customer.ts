import { defineDocumentModel, materialize, ph } from "document-model";
export const customerModel = defineDocumentModel({
  id: "acme/customer",
  name: "Customer",
  description: "A customer",
  author: { name: "Acme" },
  extension: ".cst",
  version: 1,
  scopes: {
    global: {
      schema: ph.object("CustomerState", {
        fields: { country: ph.String({ required: true }) },
      }),
      initialValue: { country: "DE" },
    },
  },
});
export const CustomerV1 = materialize(customerModel.version({ modules: [] }));
