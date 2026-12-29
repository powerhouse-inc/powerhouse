import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import { ph } from "document-model";
import { ProposalIndex } from "../../processors/proposal-index/index.js";

const result = ph.object("SearchResult", {
  fields: {
    id: ph.String({ required: true }),
    title: ph.String({ required: true }),
  },
});

export class SearchSubgraph extends Subgraph {
  static override readonly subgraphName = "search";

  static override getSchema(
    schema: SchemaBuilder<SearchSubgraph>,
  ): readonly SubgraphSchemaEntry<SearchSubgraph>[] {
    return [
      schema.query("searchProposals", {
        args: {
          roundId: ph.String({ required: true }),
          text: ph.String({ required: true }),
        },
        type: ph.list(ph.ref(result, { required: true }), { required: true }),
        resolve: async ({ args, request, subgraph }) => {
          const drive = await subgraph.assertCanRead(args.roundId, request);
          const round = await request.clients.read.get<DocumentDriveDocument>(
            drive.fetchIdentifier,
          );
          const ids = round.state.global.nodes
            .filter((node) => node.kind === "file")
            .map((node) => node.id);
          if (ids.length === 0) return [];
          const query = ProposalIndex.query(args.roundId, subgraph.relationalDb)
            .selectFrom("proposals")
            .select(["document_id as id", "title"])
            .where("document_id", "in", ids)
            .where("title", "ilike", `%${args.text}%`);
          return subgraph.readableByHost(await query.execute(), request);
        },
      }),
    ];
  }
}
