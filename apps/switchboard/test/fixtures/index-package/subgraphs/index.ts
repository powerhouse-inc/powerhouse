import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { InvoiceV1 } from "../document-models/index.js";

export class BillingSubgraph extends Subgraph {
  static override readonly subgraphName = "billing";
  static override getSchema(
    schema: SchemaBuilder<BillingSubgraph>,
  ): readonly SubgraphSchemaEntry<BillingSubgraph>[] {
    return schema.indexQueries("billing", {
      typeName: "BillingQueries",
      fields: {
        invoices: {
          index: InvoiceV1.indexes.byStatus,
          keyNames: ["status"],
          audience: "finance",
        },
        privateInvoices: {
          index: InvoiceV1.indexes.byStatus,
          keyNames: ["status"],
        },
      },
    });
  }
}
