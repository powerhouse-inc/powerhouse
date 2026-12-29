import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { GraphQLError } from "graphql";
import { Proposal } from "../../document-models/proposal/index.js";

const details = ph.object("ProposalDetails", {
  fields: {
    id: ph.String({ required: true }),
    title: ph.String({ required: true }),
    summary: ph.String({ required: true }),
  },
});

export class ProposalsSubgraph extends Subgraph {
  static override readonly subgraphName = "proposals";

  static override getSchema(
    schema: SchemaBuilder<ProposalsSubgraph>,
  ): readonly SubgraphSchemaEntry<ProposalsSubgraph>[] {
    return [
      schema.query("proposal", {
        args: { idOrSlug: ph.String({ required: true }) },
        type: ph.ref(details, { required: true }),
        resolve: async ({ args, request, subgraph }) => {
          const id = await request.clients.read.resolveIdOrSlug(args.idOrSlug);
          if (id === args.idOrSlug) {
            await subgraph.assertCanRead(id, request);
          }
          const document = await request.clients.read.get(args.idOrSlug);
          if (!Proposal.utils.isDocumentOfType(document)) {
            throw new GraphQLError("Expected a grant proposal.");
          }
          return { id: document.header.id, ...document.state.global };
        },
      }),
    ];
  }
}
