import {
  AnalyticsPath,
  type IAnalyticsStore,
} from "@powerhousedao/analytics-engine-core";
import {
  deletedDocumentId,
  type IProcessor,
} from "@powerhousedao/shared/processors";
import type { OperationWithContext } from "document-model";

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
      if (operation.action.type !== "ADD_ENTRY" || operation.error) continue;
    }
  }

  async onDisconnect() {}
}
