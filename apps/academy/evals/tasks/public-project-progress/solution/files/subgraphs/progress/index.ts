import {
  Subgraph,
  type SchemaBuilder,
  type ScopedRouteHandle,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { milestones } from "./milestones.js";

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

  private route?: ScopedRouteHandle;

  override async onSetup() {
    this.route = this.http.get(
      "progress/:projectId",
      { auth: "public" },
      (_request, { params }) => {
        const visible = milestones.filter(
          (row) => row.projectId === params.projectId && row.published,
        );
        return Response.json({
          completed: visible.filter((row) => row.completed).length,
          total: visible.length,
        });
      },
    );
  }

  override async onDisconnect() {
    this.route?.dispose();
  }
}
