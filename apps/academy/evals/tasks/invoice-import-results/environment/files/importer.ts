import type { IReactorWriteClient } from "@powerhousedao/reactor";
import { Invoice } from "./document-models/invoice/index.js";

type CsvRow = { id: string; description: string; quantity: number };

export function submitImport(
  write: IReactorWriteClient,
  invoiceId: string,
  rows: CsvRow[],
) {
  return write.execute(
    invoiceId,
    "main",
    rows.map((input) => Invoice.actions.addLineItem(input)),
  );
}
