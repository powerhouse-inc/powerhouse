import {
  RelationalDbProcessor,
  type IRelationalDb,
  type ProcessorFilter,
} from "@powerhousedao/shared/processors";
import type { GlobalStateOf, OperationWithContext } from "document-model";
import type { Timesheet } from "../../document-models/timesheet/index.js";
import { up, type DB } from "./migrations.js";

export interface DocumentIndexer {
  hasRelationship(
    drive: string,
    document: string,
    types: string[],
  ): Promise<boolean>;
}

export class Billing extends RelationalDbProcessor<DB> {
  constructor(
    namespace: string,
    filter: ProcessorFilter,
    store: IRelationalDb<DB>,
    private readonly drive: string,
    private readonly indexer: DocumentIndexer,
  ) {
    super(namespace, filter, store, drive);
  }

  override async initAndUpgrade() {
    await up(this.relationalDb);
  }

  async onOperations(batch: OperationWithContext[]) {
    for (const { context, operation } of batch) {
      const deleted =
        operation.action.type === "DELETE_DOCUMENT"
          ? context.documentId
          : undefined;
      if (deleted !== undefined) {
        if (this.isNamespaceDrive(deleted)) return this.dropNamespace();
        await this.deleteDocumentRows(deleted);
        continue;
      }
      const { documentId, scope, resultingState } = context;
      if (scope !== "global" || !resultingState) continue;
      if (
        !(await this.indexer.hasRelationship(this.drive, documentId, ["child"]))
      )
        continue;
      const { global } = JSON.parse(resultingState) as {
        global: GlobalStateOf<typeof Timesheet>;
      };
      for (const entry of global.entries) {
        await this.relationalDb
          .insertInto("billable_entries")
          .values({
            document_id: documentId,
            entry_id: entry.id,
            minutes: entry.minutes,
          })
          .onConflict((oc) =>
            oc.columns(["document_id", "entry_id"]).doUpdateSet((eb) => ({
              minutes: eb("billable_entries.minutes", "+", entry.minutes),
            })),
          )
          .execute();
      }
    }
  }

  async onDisconnect() {}
}
