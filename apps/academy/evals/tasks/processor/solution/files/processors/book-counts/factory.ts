import type {
  IProcessorHostModule,
  ProcessorFactoryBuilder,
  ProcessorFilter,
} from "@powerhousedao/reactor-browser";
import type { PHDocumentHeader } from "document-model";
import { BookCounts, type DocumentIndexer } from "./processor.js";

export const bookCountsFactoryBuilder: ProcessorFactoryBuilder =
  (module: IProcessorHostModule) => async (driveHeader: PHDocumentHeader) => {
    const namespace = BookCounts.getNamespace(driveHeader.id);
    const store =
      await module.relationalDb.createNamespace<BookCounts>(namespace);
    const filter: ProcessorFilter = {
      branch: ["main"],
      documentId: ["*"],
      documentType: ["project/reading-list"],
      scope: ["global", "document"],
    };
    const processor = new BookCounts(
      namespace,
      filter,
      store,
      driveHeader.id,
      module.getReadModel<DocumentIndexer>("document-indexer"),
    );
    await processor.initAndUpgrade();
    return [{ processor, filter }];
  };
