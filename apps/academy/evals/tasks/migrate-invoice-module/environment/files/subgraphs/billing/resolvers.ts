import type { BaseSubgraph, Context } from "@powerhousedao/reactor-api";
import { GraphQLError } from "graphql";
import { isInvoiceDocument } from "../../document-models/invoice/index.js";
import { exposeInvoice } from "./lib.js";

export const getResolvers = (subgraph: BaseSubgraph) => ({
  Query: {
    invoice: async (
      _parent: unknown,
      args: { documentId: string },
      ctx: Context,
    ) => {
      const handle = await subgraph.assertCanRead(args.documentId, ctx);
      const document = await ctx.clients.read.get(handle.fetchIdentifier);
      if (!isInvoiceDocument(document)) {
        throw new GraphQLError("Wrong document type.");
      }
      return exposeInvoice(document);
    },
  },
});
