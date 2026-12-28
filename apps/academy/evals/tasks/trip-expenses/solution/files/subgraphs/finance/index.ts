import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { ExpenseReport } from "../../document-models/expense-report/index.js";

export class FinanceSubgraph extends Subgraph {
  static override readonly subgraphName = "finance";
  static override getSchema(
    schema: SchemaBuilder<FinanceSubgraph>,
  ): readonly SubgraphSchemaEntry<FinanceSubgraph>[] {
    return [
      schema.query("expenseTotalCents", {
        args: { reportId: ph.String({ required: true }) },
        type: ph.Int({ required: true }),
        resolve: async ({ args, request, subgraph }) => {
          const handle = await subgraph.assertCanRead(args.reportId, request);
          const doc = await request.clients.read.get(handle.fetchIdentifier);
          if (!ExpenseReport.utils.isDocumentOfType(doc))
            throw new Error("Not an expense report.");
          return doc.state.global.totalCents;
        },
      }),
    ];
  }
}
