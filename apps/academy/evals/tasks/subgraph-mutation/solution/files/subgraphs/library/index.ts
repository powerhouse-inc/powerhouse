import {
  rejectionGraphQLError,
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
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
          const handle = await subgraph.assertCanWrite(
            args.documentId,
            request,
          );
          const write = await request.clients.write.execute(
            handle.fetchIdentifier,
            "main",
            [
              ReadingList.actions.addBook({
                id: args.id,
                title: args.title,
                author: args.author,
              }),
            ],
          );
          const { job } = await write.readable;
          const rejected = job.result?.actions.find(
            (action) => action.kind !== "applied",
          );
          if (rejected) throw rejectionGraphQLError(rejected);
          return true;
        },
      }),
    ];
  }
}
