import type {
  ProcessorFactoryBuilder,
  ProcessorFilter,
} from "@powerhousedao/reactor-browser";
import { InvoiceReport, type Report } from "./processor.js";

export const invoiceReportFactoryBuilder: ProcessorFactoryBuilder =
  (module) => async (drive) => {
    const namespace = InvoiceReport.getNamespace(drive.id);
    const db = await module.relationalDb.createNamespace<Report>(namespace);
    const filter: ProcessorFilter = {
      documentType: ["billing/invoice"],
      documentId: ["*"],
      branch: ["main"],
      scope: ["global"],
    };
    const processor = new InvoiceReport(namespace, filter, db, drive.id);
    await processor.initAndUpgrade();
    return [{ processor, filter }];
  };
