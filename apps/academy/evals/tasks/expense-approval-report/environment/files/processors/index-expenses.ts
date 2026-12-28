import {
  deletedDocumentId,
  RelationalDbProcessor,
} from "@powerhousedao/shared/processors";
import type { ProcessorFactoryBuilder } from "@powerhousedao/reactor-browser";
import type { GlobalStateOf, OperationWithContext } from "document-model";
import type { Expense } from "../document-models/expense/index.js";

interface DB {
  expenses: { document_id: string; amount_cents: number; status: string };
}

export class ExpenseIndex extends RelationalDbProcessor<DB> {
  static override getNamespace(_driveId: string) {
    return "FinanceIndex";
  }

  async initAndUpgrade() {
    await this.relationalDb.schema
      .createTable("expenses")
      .addColumn("document_id", "text", (column) => column.primaryKey())
      .addColumn("amount_cents", "integer", (column) => column.notNull())
      .addColumn("status", "text", (column) => column.notNull())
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
      const { global } = JSON.parse(resultingState) as {
        global: GlobalStateOf<typeof Expense>;
      };
      const row = { status: global.status, amount_cents: global.amountCents };
      await this.relationalDb
        .insertInto("expenses")
        .values({ document_id: documentId, ...row })
        .onConflict((oc) => oc.column("document_id").doUpdateSet(row))
        .execute();
    }
  }

  async onDisconnect() {}
}

export const expenseIndex: ProcessorFactoryBuilder =
  (module) =>
  async ({ id }) => {
    const namespace = ExpenseIndex.getNamespace(id);
    const db = await module.relationalDb.createNamespace<DB>(namespace);
    const filter = { documentType: ["finance/expense"], branch: ["main"] };
    const processor = new ExpenseIndex(namespace, filter, db, id);
    await processor.initAndUpgrade();
    return [{ processor, filter }];
  };
