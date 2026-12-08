import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { GraphQLError } from "graphql";
import { ReadingList } from "../../document-models/reading-list/index.js";
import { LibraryBook } from "./schema.js";

export class LibrarySubgraph extends Subgraph {
  static override readonly subgraphName = "library";

  static override getSchema(
    schema: SchemaBuilder<LibrarySubgraph>,
  ): readonly SubgraphSchemaEntry<LibrarySubgraph>[] {
    return [
      schema.query("books", {
        args: { documentId: ph.String({ required: true }) },
        type: ph.list(ph.ref(LibraryBook, { required: true }), {
          required: true,
        }),
        resolve: async ({ args, request, subgraph }) => {
          const handle = await subgraph.assertCanRead(args.documentId, request);
          const document = await request.clients.read.get(
            handle.fetchIdentifier,
          );
          if (!ReadingList.utils.isDocumentOfType(document)) {
            throw new GraphQLError("The document is not a reading list.");
          }
          return document.state.global.books;
        },
      }),
    ];
  }
}
