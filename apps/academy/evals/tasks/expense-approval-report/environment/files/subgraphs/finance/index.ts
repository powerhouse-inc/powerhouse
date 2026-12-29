import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import { ph } from "document-model";
import { ExpenseIndex } from "../../processors/index-expenses.js";

const line = ph.object("ReimbursementLine", {
  fields: {
    id: ph.String({ required: true }),
    amountCents: ph.Int({ required: true }),
  },
});
const result = ph.object("ReimbursementReport", {
  fields: {
    lines: ph.list(ph.ref(line, { required: true }), { required: true }),
    totalCents: ph.Int({ required: true }),
  },
});

export class FinanceSubgraph extends Subgraph {
  static override readonly subgraphName = "finance";

  static override getSchema(
    schema: SchemaBuilder<FinanceSubgraph>,
  ): readonly SubgraphSchemaEntry<FinanceSubgraph>[] {
    return [
      schema.query("reimbursementReport", {
        args: { driveId: ph.String({ required: true }) },
        type: ph.ref(result, { required: true }),
        resolve: async ({ args, request, subgraph }) => {
          const drive = await subgraph.assertCanRead(args.driveId, request);
          const document =
            await request.clients.read.get<DocumentDriveDocument>(
              drive.fetchIdentifier,
            );
          const ids = document.state.global.nodes
            .filter((node) => node.kind === "file")
            .map((node) => node.id);
          if (!ids.length) return { lines: [], totalCents: 0 };
          const rows = await ExpenseIndex.query(
            args.driveId,
            subgraph.relationalDb,
          )
            .selectFrom("expenses")
            .select([
              "document_id as id",
              "amount_cents as amountCents",
              "status",
            ])
            .where("document_id", "in", ids)
            .execute();
          const lines = rows;
          const totalCents = lines.reduce(
            (sum, item) => sum + item.amountCents,
            0,
          );
          return { lines, totalCents };
        },
      }),
    ];
  }
}
