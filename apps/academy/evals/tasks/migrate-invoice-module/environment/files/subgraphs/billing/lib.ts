import type { InvoiceDocument } from "../../document-models/invoice/index.js";

export function exposeInvoice(document: InvoiceDocument) {
  return { id: document.header.id, reference: document.state.global.reference };
}
