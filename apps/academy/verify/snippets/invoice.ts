import { materialize } from "document-model";
import { invoiceV1 } from "./v1/index.js";
export const InvoiceV1 = materialize(invoiceV1);
export const Invoice = InvoiceV1;
