import { RelationalDbProcessor } from "@powerhousedao/shared/processors";
import type { OperationWithContext } from "document-model";

export type Report = {
  billing_report: {
    invoice_id: string;
    first_line: string;
    row_id: string;
    line_count: number;
    cents: number;
  };
  billing_events: { operation_id: string };
};

export class InvoiceReport extends RelationalDbProcessor<Report> {
  override async initAndUpgrade() {
    await this.relationalDb.schema
      .createTable("billing_report")
      .ifNotExists()
      .addColumn("invoice_id", "text", (column) => column.primaryKey())
      .addColumn("row_id", "text", (column) => column.notNull())
      .addColumn("first_line", "text", (column) => column.notNull())
      .addColumn("line_count", "integer", (column) => column.notNull())
      .addColumn("cents", "integer", (column) => column.notNull())
      .execute();
    await this.relationalDb.schema
      .createTable("billing_events")
      .ifNotExists()
      .addColumn("operation_id", "text", (column) => column.primaryKey())
      .execute();
  }

  async onOperations(operations: OperationWithContext[]) {
    for (const { operation, context } of operations) {
      if (operation.action.type !== "ADD_LINE" || operation.error) continue;
      const { id, cents } = operation.action.input as {
        id: string;
        cents: number;
      };
      await this.relationalDb.transaction().execute(async (db) => {
        const event = await db
          .insertInto("billing_events")
          .values({ operation_id: operation.id })
          .onConflict((c) => c.column("operation_id").doNothing())
          .returning("operation_id")
          .executeTakeFirst();
        if (!event) return;
        await db
          .insertInto("billing_report")
          .values({
            invoice_id: context.documentId,
            first_line: id,
            row_id: crypto.randomUUID(),
            line_count: 1,
            cents,
          })
          .onConflict((c) =>
            c.column("invoice_id").doUpdateSet((eb) => ({
              line_count: eb("billing_report.line_count", "+", 1),
              cents: eb("billing_report.cents", "+", cents),
            })),
          )
          .execute();
      });
    }
  }

  async onDisconnect() {}
}
