import type {
  ProcessorFactoryBuilder,
  ProcessorFilter,
} from "@powerhousedao/reactor-browser";
import { WorkOrderIndex } from "./processor.js";

export const workOrderIndexFactoryBuilder: ProcessorFactoryBuilder =
  (module) => async (drive) => {
    const filter: ProcessorFilter = {
      branch: ["main"],
      documentId: ["*"],
      documentType: ["project/work-order"],
      scope: ["global"],
    };
    const name = WorkOrderIndex.getNamespace(drive.id);
    const db = await module.relationalDb.createNamespace<WorkOrderIndex>(name);
    const processor = new WorkOrderIndex(name, filter, db, drive.id);
    await processor.initAndUpgrade();
    return [{ processor, filter }];
  };
