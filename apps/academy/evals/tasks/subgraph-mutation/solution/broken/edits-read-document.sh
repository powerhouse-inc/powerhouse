#!/bin/bash
# Wrong: the mutation reads the document and pushes the book onto the state it
# read, instead of dispatching ADD_BOOK through the write client, so the
# reactor never stores the book.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > subgraphs/library/index.ts <<'TS'
import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { GraphQLError } from "graphql";
import { ReadingList } from "../../document-models/reading-list/index.js";

export class LibrarySubgraph extends Subgraph {
  static override readonly subgraphName = "library";

  static override getSchema(
    schema: SchemaBuilder<LibrarySubgraph>,
  ): readonly SubgraphSchemaEntry<LibrarySubgraph>[] {
    return [
      schema.mutation("addBook", {
        args: {
          documentId: ph.String({ required: true }),
          id: ph.String({ required: true }),
          title: ph.String({ required: true }),
          author: ph.String({ required: true }),
        },
        type: ph.Boolean({ required: true }),
        resolve: async ({ args, request, subgraph }) => {
          const handle = await subgraph.assertCanWrite(args.documentId, request);
          const document = await request.clients.read.get(
            handle.fetchIdentifier,
          );
          if (!ReadingList.utils.isDocumentOfType(document)) {
            throw new GraphQLError("The document is not a reading list.");
          }
          document.state.global.books.push({
            id: args.id,
            title: args.title,
            author: args.author,
          });
          return true;
        },
      }),
    ];
  }
}
TS
