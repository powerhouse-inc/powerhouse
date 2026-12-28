import type { ProcessorFactoryBuilder } from "@powerhousedao/reactor-browser";
import { TimeReport, type Indexer } from "./processor.js";

export const timeReportFactory: ProcessorFactoryBuilder =
  (module) =>
  ({ id }) => [
    {
      processor: new TimeReport(
        module.analyticsStore,
        id,
        module.getReadModel<Indexer>("document-indexer"),
      ),
      filter: {
        branch: ["main"],
        documentType: ["project/timesheet"],
      },
    },
  ];
