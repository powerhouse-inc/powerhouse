---
title: Serve processor data from a subgraph
description: Query a relational processor's tables from a subgraph resolver, keep the rows to what the caller may read, and scope them to one drive. Read it when a subgraph serves a read model that a processor builds.
---

# Serve processor data from a subgraph

A relational processor's static `query(driveId, relationalDb)` returns a read-only query builder over the tables it wrote for that drive. A subgraph passes `subgraph.relationalDb` and serves the rows. The processor must run in Switchboard, with `switchboard` in `--apps`. See [Create a processor](../07-processors/02-create-a-processor.md).

The examples read the `TodoIndex` processor that `ph generate processor --name "Todo Index" --type relationalDb` scaffolds. Its table is `documents`, with the columns `document_id`, `document_type` and `updated_at`.

## Query the tables

The query builder has `selectFrom`, `selectNoFrom`, `with` and `withRecursive`, typed by the processor's `DB` type. It has no write methods. Only the processor writes its tables.

```ts
// subgraphs/todo-search/schema.ts
import { ph } from "document-model";

export const TodoSearchDocument = ph.object("TodoSearchDocument", {
  fields: {
    documentId: ph.String({ required: true }),
    updatedAt: ph.String({ required: true }),
  },
});
```

```ts
// subgraphs/todo-search/index.ts
import {
  applyReadableFilter,
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { TodoIndex } from "../../processors/todo-index/index.js";
import { TodoSearchDocument } from "./schema.js";

export class TodoSearchSubgraph extends Subgraph {
  static override readonly subgraphName = "todo-search";

  static override getSchema(
    schema: SchemaBuilder<TodoSearchSubgraph>,
  ): readonly SubgraphSchemaEntry<TodoSearchSubgraph>[] {
    return [
      schema.query("todoSearchDocuments", {
        args: { driveId: ph.String({ required: true }) },
        type: ph.list(ph.ref(TodoSearchDocument, { required: true }), {
          required: true,
        }),
        resolve: async ({ args, request, subgraph }) => {
          const access = await subgraph.indexAccess(request, args.driveId);
          const query = TodoIndex.query(args.driveId, subgraph.relationalDb)
            .selectFrom("documents")
            .select(["document_id as documentId", "updated_at as updatedAt"]);
          return applyReadableFilter(query, "document_id", access).execute();
        },
      }),
    ];
  }
}
```

## Keep rows to what the caller may read

The query builder doesn't check document permissions. A row from a document the caller may not open is served like any other row. The preceding example filters the rows in two calls:

1. `subgraph.indexAccess(request, driveId)` returns the caller's filter for that drive. It matches no row when the caller may not read the drive.
2. `applyReadableFilter(query, column, filter)` adds the filter to the query. `column` is the column that holds the document id.

Call `indexAccess` once per resolver, and apply its filter to every query the resolver runs. Under the `OPEN` policy, the filter matches every row. See [Check the caller in a subgraph](04-authorization.md) for the policies.

## Scope the rows to one drive

Switchboard runs one instance of the processor per drive, and every instance receives the operations of the documents in every drive. So the tables of one drive's namespace hold rows for documents of all drives. A query with only `driveId` returns them all.

To keep the documents of one drive, read the drive and keep the rows whose document is a file node in it. Import `DocumentDriveDocument` as a type from `@powerhousedao/shared/document-drive`. Then build the query in the preceding resolver like this:

```ts
const drive = await subgraph.assertCanRead(args.driveId, request);
const driveDocument = await request.clients.read.get<DocumentDriveDocument>(
  drive.fetchIdentifier,
);
const fileIds = driveDocument.state.global.nodes
  .filter((node) => node.kind === "file")
  .map((node) => node.id);
if (fileIds.length === 0) return [];
const query = TodoIndex.query(args.driveId, subgraph.relationalDb)
  .selectFrom("documents")
  .select(["document_id as documentId", "updated_at as updatedAt"])
  .where("document_id", "in", fileIds);
```

To store the rows once instead of once per drive, give the processor one namespace for all drives with `getNamespace`. See [Build a relational processor](../07-processors/03-relational-processors.md).
