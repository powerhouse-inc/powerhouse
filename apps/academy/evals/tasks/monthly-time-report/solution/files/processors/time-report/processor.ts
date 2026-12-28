import {
  AnalyticsPath,
  type IAnalyticsStore,
} from "@powerhousedao/analytics-engine-core";
import {
  deletedDocumentId,
  type IProcessor,
} from "@powerhousedao/shared/processors";
import type { GlobalStateOf, OperationWithContext } from "document-model";
import type { Timesheet } from "../../document-models/timesheet/index.js";
import { workDay } from "../../calendar.js";

export interface Indexer {
  hasRelationship(drive: string, id: string, types: string[]): Promise<boolean>;
}

export class TimeReport implements IProcessor {
  constructor(
    private readonly store: IAnalyticsStore,
    private readonly driveId: string,
    private readonly indexer: Indexer,
  ) {}

  async onOperations(batch: OperationWithContext[]) {
    const drive = `ph/drive/${this.driveId}`;
    for (const item of batch) {
      const { operation, context } = item;
      const deleted = deletedDocumentId(item);
      const source = AnalyticsPath.fromString(
        `${drive}/doc/${deleted ?? context.documentId}`,
      );
      if (deleted) {
        await this.store.clearSeriesBySource(source, true);
        continue;
      }
      if (
        context.scope !== "global" ||
        operation.error ||
        operation.action.type !== "ADD_ENTRY"
      )
        continue;
      const belongs = await this.indexer.hasRelationship(
        this.driveId,
        context.documentId,
        ["child"],
      );
      if (!belongs) continue;
      const entry = operation.action.input as GlobalStateOf<
        typeof Timesheet
      >["entries"][number];
      await this.store.addSeriesValue({
        source,
        metric: "BillableMinutes",
        value: entry.minutes,
        start: workDay(entry.workDate),
        dimensions: { drive: AnalyticsPath.fromString(drive) },
      });
    }
  }

  async onDisconnect() {}
}
