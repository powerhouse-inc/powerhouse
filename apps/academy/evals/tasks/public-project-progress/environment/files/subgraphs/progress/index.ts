import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";

export class ProgressSubgraph extends Subgraph {
  static override readonly subgraphName = "progress";

  static override getSchema(
    schema: SchemaBuilder<ProgressSubgraph>,
  ): readonly SubgraphSchemaEntry<ProgressSubgraph>[] {
    return [
      schema.query("progressService", {
        type: ph.String({ required: true }),
        resolve: () => "online",
      }),
    ];
  }
}
