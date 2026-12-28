import { RelationalDbProcessor } from "@powerhousedao/shared/processors";
import type { OperationWithContext } from "document-model";
import { up } from "./migrations.js";
import type { DB } from "./schema.js";

export class WorkOrderIndex extends RelationalDbProcessor<DB> {
  override async initAndUpgrade() {
    await up(this.relationalDb);
  }

  async record(documentId: string, closed: boolean) {
    await this.relationalDb
      .insertInto("work_orders")
      .values({ document_id: documentId, closed })
      .onConflict((conflict) =>
        conflict.column("document_id").doUpdateSet({ closed }),
      )
      .execute();
  }

  async onOperations(operations: OperationWithContext[]) {
    for (const { operation, context } of operations) {
      if (
        operation.error ||
        !context.resultingState ||
        context.scope !== "global"
      )
        continue;
      const { global } = JSON.parse(context.resultingState) as {
        global: { depotId: string; closed: boolean };
      };
      if (global.depotId === this._driveId)
        await this.record(context.documentId, global.closed);
    }
  }

  async onDisconnect() {}
}
