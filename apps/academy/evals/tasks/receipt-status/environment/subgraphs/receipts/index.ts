import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";

const status = ph.object("ReceiptStatus", {
  fields: { status: ph.String({ required: true }), sizeBytes: ph.Int() },
});

export class ReceiptsSubgraph extends Subgraph {
  static override readonly subgraphName = "receipts";
  static override getSchema(
    schema: SchemaBuilder<ReceiptsSubgraph>,
  ): readonly SubgraphSchemaEntry<ReceiptsSubgraph>[] {
    return [
      schema.query("receiptStatus", {
        args: {
          reportId: ph.String({ required: true }),
          expenseId: ph.String({ required: true }),
        },
        type: ph.ref(status),
        resolve: async () => ({ status: "MISSING", sizeBytes: null }),
      }),
    ];
  }
}
