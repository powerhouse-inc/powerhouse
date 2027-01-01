---
title: Serve processor data from a subgraph
description: Query a relational processor's tables from a subgraph resolver, keep the rows to what the caller may read, and scope them to one drive. Read it when a subgraph serves a read model that a processor builds.
---

# Serve processor data from a subgraph

A relational processor's static `query(driveId, relationalDb)` returns a read-only query builder over the tables it wrote for that drive. A subgraph passes `subgraph.relationalDb` and serves the rows. The processor must run in Switchboard, with `switchboard` in `--apps`. See [Create a processor](../07-processors/02-create-a-processor.md).

The examples read the `TodoIndex` processor that `ph generate processor --name "Todo Index" --type relationalDb` scaffolds. Its table is `documents`, with the columns `document_id`, `document_type` and `updated_at`.

For a lookup that uses fields from one or more document models, you can [publish an index](07-publish-an-index.md) without a processor.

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
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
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
          const handle = await subgraph.assertCanRead(args.driveId, request);
          const drive = await request.clients.read.get<DocumentDriveDocument>(
            handle.fetchIdentifier,
          );
          const files = drive.state.global.nodes
            .filter((node) => node.kind === "file")
            .map((node) => node.id);
          const ids = await subgraph.filterReadableDocumentIds(files, request);
          if (ids.length === 0) return [];
          return TodoIndex.query(drive.header.id, subgraph.relationalDb)
            .selectFrom("documents")
            .select(["document_id as documentId", "updated_at as updatedAt"])
            .where("document_id", "in", ids)
            .execute();
        },
      }),
    ];
  }
}
```

## Keep rows to what the caller may read

The query builder doesn't check permissions. The example assumes each row comes from one document.

1. Call `assertCanRead` on the drive. A refused drive stops the resolver.
2. Read the drive with `handle.fetchIdentifier`. Collect the IDs of its file nodes, including files in folders.
3. Call `filterReadableDocumentIds` with those IDs and the request. If the result is empty, return an empty list.
4. Restrict the query to those IDs before you sort, count, or limit the rows.

For a join or a total, check every contributing document before you combine rows. One readable ID on a total can't prove access to its inputs. See [Check the caller in a subgraph](04-authorization.md).

## Scope the rows to one drive

The processor's namespace can hold rows for documents in other drives. Use the drive's current file nodes to check membership. For files at the root, add `node.parentFolder === null` to the file filter.

To store the rows once instead of once per drive, give the processor one namespace for all drives with `getNamespace`. See [Build a relational processor](../07-processors/03-relational-processors.md).
