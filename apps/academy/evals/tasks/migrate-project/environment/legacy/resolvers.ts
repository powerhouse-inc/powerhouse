import type { BaseSubgraph, Context } from "@powerhousedao/reactor-api";
import { GraphQLError } from "graphql";
import { isReadingListDocument } from "../../document-models/reading-list/index.js";
import { toLibraryBook } from "./lib.js";

export const getResolvers = (subgraph: BaseSubgraph) => ({
  Query: {
    books: async (
      _parent: unknown,
      args: { documentId: string },
      ctx: Context,
    ) => {
      const handle = await subgraph.assertCanRead(args.documentId, ctx);
      const document = await ctx.clients.read.get(handle.fetchIdentifier);
      if (!isReadingListDocument(document)) {
        throw new GraphQLError("The document is not a reading list.");
      }
      return document.state.global.books.map(toLibraryBook);
    },
  },
});
