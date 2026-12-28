import type {
  ProcessorFactoryBuilder,
  ProcessorFilter,
} from "@powerhousedao/reactor-browser";
import { Billing, type DocumentIndexer } from "./processor.js";

export const billingFactoryBuilder: ProcessorFactoryBuilder =
  (module) =>
  async ({ id }) => {
    const namespace = Billing.getNamespace(id);
    const store = await module.relationalDb.createNamespace<Billing>(namespace);
    const filter: ProcessorFilter = {
      branch: ["main"],
      documentType: ["project/timesheet"],
      scope: ["global", "document"],
    };
    const indexer = module.getReadModel<DocumentIndexer>("document-indexer");
    const processor = new Billing(namespace, filter, store, id, indexer);
    await processor.initAndUpgrade();
    return [{ processor, filter }];
  };
