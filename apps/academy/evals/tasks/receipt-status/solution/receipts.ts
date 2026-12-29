import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { ExpenseReport } from "../../document-models/expense-report/index.js";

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
        resolve: async ({ args, subgraph, request }) => {
          const handle = await subgraph.assertCanRead(args.reportId, request);
          const doc = await request.clients.read.get(handle.fetchIdentifier);
          if (!ExpenseReport.utils.isDocumentOfType(doc)) return null;
          const receipt = doc.state.global.expenses.find(
            (line) => line.id === args.expenseId,
          )?.receipt;
          if (!receipt) return null;
          try {
            const { blob } = await subgraph
              .attachmentsFor(request)
              .downloadBlob({ documentId: doc.header.id, ref: receipt.file });
            return { status: "READY", sizeBytes: blob.size };
          } catch (error) {
            if (error instanceof Error && error.name === "AttachmentPending")
              return { status: "PENDING", sizeBytes: null };
            throw error;
          }
        },
      }),
    ];
  }
}
