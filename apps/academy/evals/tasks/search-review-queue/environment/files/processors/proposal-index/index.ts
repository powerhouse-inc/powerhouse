import {
  deletedDocumentId,
  RelationalDbProcessor,
} from "@powerhousedao/shared/processors";
import type { ProcessorFactoryBuilder } from "@powerhousedao/reactor-browser";
import type { GlobalStateOf, OperationWithContext } from "document-model";
import type { Proposal } from "../../document-models/proposal/index.js";

interface DB {
  proposals: { document_id: string; title: string };
}

export class ProposalIndex extends RelationalDbProcessor<DB> {
  static override getNamespace(_driveId: string) {
    return "ProposalIndex";
  }

  async initAndUpgrade() {
    await this.relationalDb.schema
      .createTable("proposals")
      .addColumn("document_id", "text", (column) => column.primaryKey())
      .addColumn("title", "text", (column) => column.notNull())
      .ifNotExists()
      .execute();
  }

  async onOperations(batch: OperationWithContext[]) {
    for (const item of batch) {
      const deleted = deletedDocumentId(item);
      if (deleted) {
        await this.deleteDocumentRows(deleted);
        continue;
      }
      const { documentId, scope, resultingState } = item.context;
      if (scope !== "global" || !resultingState) continue;
      const state = JSON.parse(resultingState) as {
        global: GlobalStateOf<typeof Proposal>;
      };
      const title = state.global.title;
      await this.relationalDb
        .insertInto("proposals")
        .values({ document_id: documentId, title })
        .onConflict((oc) => oc.column("document_id").doUpdateSet({ title }))
        .execute();
    }
  }

  async onDisconnect() {}
}

export const indexFactory: ProcessorFactoryBuilder =
  (module) =>
  async ({ id }) => {
    const namespace = ProposalIndex.getNamespace(id);
    const store = await module.relationalDb.createNamespace<DB>(namespace);
    const filter = { documentType: ["project/proposal"], branch: ["main"] };
    const processor = new ProposalIndex(namespace, filter, store, id);
    await processor.initAndUpgrade();
    return [{ processor, filter }];
  };
