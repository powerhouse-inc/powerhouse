# Subgraph Migration Guide (v6)

:::tip
This guide covers the **breaking changes** to the GraphQL subgraph API introduced in the v6 Reactor. If you were querying the old `/graphql/document-drive` or `/graphql/system` endpoints, or building custom subgraphs, **this migration is required**.
:::

## Overview

The v6 Reactor replaced the legacy hardcoded subgraphs (`document-drive`, `system`) with a new architecture:

- **Reactor subgraph** (`/graphql/r`) — manages drives, documents, sync, and subscriptions
- **Document-model subgraphs** (`/graphql/<model-name>`) — auto-generated per document model, with namespaced queries and mutations
- **Custom subgraphs** — user-defined subgraphs now extend `BaseSubgraph` with `reactorClient`

## Endpoint changes

| Legacy endpoint           | v6 endpoint             | Notes                                   |
| ------------------------- | ----------------------- | --------------------------------------- |
| `/graphql/document-drive` | `/graphql/r`            | Drive and document management           |
| `/graphql/system`         | `/graphql/r`            | Sync operations moved to reactor        |
| `/graphql/<custom>`       | `/graphql/<custom>`     | Custom subgraphs still user-defined     |
| N/A                       | `/graphql/<model-name>` | New: auto-generated per document model  |
| `/graphql`                | `/graphql`              | Supergraph still combines all subgraphs |

## Querying and mutating documents

In v6, every operation can be done through the **reactor subgraph** (`/graphql/r`) — which is generic and works with any document type — or through a **document-model subgraph** (`/graphql/<model-name>`) — which is namespaced and type-specific. Both are shown below for each operation.

Document-model subgraphs are auto-generated for each registered document model and provide:

- `document(idOrSlug)` — get a single document
- `documents(paging)` — list all documents of this type
- `findDocuments(search, view, paging)` — search within this type
- `documentOutgoingRelationships(sourceIdOrSlug, relationshipType)` — filtered to this type
- `documentIncomingRelationships(targetIdOrSlug, relationshipType)`
- `createDocument(name, parentIdOrSlug)` mutation
- Per-operation mutations (e.g. `addTodoItem(documentIdOrSlug, input)`)
- Async variants of each mutation (e.g. `addTodoItemAsync(documentIdOrSlug, input)`)

On the reactor subgraph, `document`, `findDocuments`, `documentOutgoingRelationships`, `documentIncomingRelationships`, `documentOutgoingRelationshipEdges`, and `documentIncomingRelationshipEdges` take an optional `consistency: ConsistencyTokenInput`. Pass the `consistencyToken` a job reports (`JobInfo.consistencyToken`) and the read waits until the read models hold every operation it names, so a client can read its own write:

```graphql
query ($id: String!, $c: ConsistencyTokenInput!) {
  document(idOrSlug: $id, consistency: $c) {
    document { id lastModifiedAtUtcIso }
  }
}
```

### Getting a drive and its contents

**Legacy:**

```graphql
# Legacy — /graphql/document-drive
query {
  drive {
    id
    name
    nodes {
      ... on FileNode {
        id
        name
        documentType
      }
      ... on FolderNode {
        id
        name
      }
    }
  }
}
```

**v6 (reactor subgraph):**

```graphql
# v6 — /graphql/r
query {
  document(idOrSlug: "my-drive-slug") {
    document {
      id
      name
      documentType
      state
    }
    childIds
  }
}
```

**v6 (document-model subgraph):**

```graphql
# v6 — /graphql/document-drive (or via supergraph)
query {
  DocumentDrive {
    document(idOrSlug: "my-drive-slug") {
      document {
        id
        name
        state {
          global {
            nodes { ... }
          }
        }
      }
    }
  }
}
```

### Listing children of a drive

**Legacy:** Children were returned inline via the `drive.nodes` field (see above).

**v6 (reactor subgraph):**

```graphql
# v6 — /graphql/r
query {
  documentOutgoingRelationships(
    sourceIdOrSlug: "my-drive-slug"
    relationshipType: "child"
  ) {
    items {
      id
      name
      documentType
      state
    }
    hasNextPage
  }
}
```

**v6 (document-model subgraph):** To get only children of a specific type (e.g. todo lists):

```graphql
# v6 — /graphql/to-do-list (or via supergraph)
query {
  ToDoList {
    documentOutgoingRelationships(
      sourceIdOrSlug: "my-drive-slug"
      relationshipType: "child"
    ) {
      items {
        id
        name
        state {
          global {
            items {
              id
              text
              checked
            }
          }
        }
      }
      hasNextPage
      cursor
    }
  }
}
```

### Finding documents by type

**Legacy:** Not directly available — required iterating `drive.nodes` and filtering by `documentType`.

**v6 (reactor subgraph):**

```graphql
# v6 — /graphql/r
query {
  findDocuments(search: { type: "powerhouse/todo-list" }) {
    items {
      id
      name
      state
    }
    hasNextPage
    cursor
  }
}
```

**v6 (document-model subgraph):** The type filter is built in:

```graphql
# v6 — /graphql/to-do-list (or via supergraph)
query {
  ToDoList {
    documents {
      items {
        id
        name
        state {
          global {
            items {
              id
              text
              checked
            }
          }
        }
      }
      hasNextPage
      cursor
    }
  }
}
```

### Getting a single document

**Legacy:**

```graphql
# Legacy — /graphql/document-drive
query {
  document(id: "abc123") {
    id
    name
    # ... limited to drive-level fields
  }
}
```

**v6 (reactor subgraph):**

```graphql
# v6 — /graphql/r
query {
  document(idOrSlug: "abc123") {
    document {
      id
      name
      documentType
      state
    }
    childIds
  }
}
```

**v6 (document-model subgraph):**

```graphql
# v6 — /graphql/to-do-list (or via supergraph)
query {
  ToDoList {
    document(idOrSlug: "abc123") {
      document {
        id
        name
        state {
          global {
            items {
              id
              text
              checked
            }
          }
        }
      }
    }
  }
}
```

### Creating a drive

**Legacy:**

```graphql
# Legacy — /graphql/document-drive
mutation {
  addDrive(name: "tutorial") {
    id
    name
  }
}
```

**v6 (reactor subgraph):**

```graphql
# v6 — /graphql/r
mutation {
  createDocument(
    document: { documentType: "powerhouse/document-drive", name: "tutorial" }
  ) {
    id
    name
  }
}
```

**v6 (document-model subgraph):**

```graphql
# v6 — /graphql/document-drive (or via supergraph)
mutation {
  DocumentDrive {
    createDocument(name: "tutorial") {
      id
      name
    }
  }
}
```

### Creating a document

In the legacy system, documents were created indirectly through drive operations or via Connect's internal APIs. In v6, documents are created directly.

**v6 (reactor subgraph):**

```graphql
# v6 — /graphql/r
mutation {
  createDocument(
    document: { documentType: "powerhouse/todo-list", name: "My List" }
    parentIdOrSlug: "my-drive-slug"
  ) {
    id
    name
  }
}
```

**v6 (document-model subgraph):**

```graphql
# v6 — /graphql/to-do-list (or via supergraph)
mutation {
  ToDoList {
    createDocument(name: "My List", parentIdOrSlug: "my-drive-slug") {
      id
      name
    }
  }
}
```

### Applying operations to a document

In the legacy system, document operations were applied through strand-based push/pull via the `system` subgraph. In v6, operations are applied directly.

**v6 (reactor subgraph):**

```graphql
# v6 — /graphql/r
mutation {
  execute(
    documentIdOrSlug: "abc123"
    actions: [
      {
        type: "ADD_TODO_ITEM"
        input: { text: "Buy milk" }
        scope: "global"
        id: "op-1"
        timestampUtcMs: "1711900000000"
      }
    ]
  ) {
    id
    name
    state
  }
}
```

**v6 (document-model subgraph):**

```graphql
# v6 — /graphql/to-do-list (or via supergraph)
mutation {
  ToDoList {
    addTodoItem(documentIdOrSlug: "abc123", input: { text: "Buy milk" }) {
      id
      state {
        global {
          items {
            id
            text
            checked
          }
        }
      }
    }
  }
}
```

## Sync API changes

### Legacy: system subgraph (strand-based sync)

The old `system` subgraph provided strand-based synchronization via pull-responder listeners:

```graphql
# Legacy — /graphql/system
mutation {
  registerPullResponderListener(filter: {
    documentType: ["powerhouse/todo-list"]
    branch: ["main"]
  }) {
    # returned a Listener object
  }
}

query {
  system {
    sync {
      strands(listenerId: "listener-123") {
        driveId
        documentId
        scope
        branch
        operations {
          type
          input
          index
          hash
          timestamp
        }
      }
    }
  }
}
```

### v6: Channel-based sync

The v6 reactor replaces the strand/listener model with channel-based sync and real-time subscriptions:

```graphql
# v6 — /graphql/r
mutation {
  touchChannel(
    input: {
      id: "channel-1"
      name: "my-sync"
      collectionId: "drive-id"
      filter: { documentId: ["*"], scope: ["global"], branch: "main" }
      sinceTimestampUtcMs: "0"
    }
  ) {
    success
    ackOrdinal
  }
}

query {
  pollSyncEnvelopes(channelId: "channel-1", outboxAck: 0, outboxLatest: 100) {
    envelopes {
      type
      operations {
        operation {
          index
          hash
          action {
            type
            input
            scope
          }
        }
        context {
          documentId
          documentType
          scope
          branch
          ordinal
        }
      }
    }
    ackOrdinal
  }
}
```

Real-time updates are available via GraphQL subscriptions:

```graphql
subscription {
  documentChanges(search: { type: "powerhouse/todo-list" }) {
    type # CREATED, UPDATED, DELETED, etc.
    documents {
      id
      name
      state
    }
  }
}
```

## Query mapping reference

| Legacy query/mutation           | v6 equivalent                                                                  | Subgraph               |
| ------------------------------- | ------------------------------------------------------------------------------ | ---------------------- |
| `drive`                         | `document(idOrSlug: driveSlug)`                                                | reactor (`/graphql/r`) |
| `drives`                        | `findDocuments(search: { type: "powerhouse/document-drive" })`                 | reactor                |
| `document(id)`                  | `document(idOrSlug)`                                                           | reactor                |
| `documents`                     | `findDocuments()`                                                              | reactor                |
| `addDrive(name)`                | `createDocument(document: { documentType: "powerhouse/document-drive", ... })` | reactor                |
| `system { sync { strands } }`   | `pollSyncEnvelopes(channelId, ...)`                                            | reactor                |
| `registerPullResponderListener` | `touchChannel(input: {...})`                                                   | reactor                |
| `pushUpdates`                   | `pushSyncEnvelopes(envelopes: [...])`                                          | reactor                |
| N/A (new)                       | `<ModelName> { document(...) }`                                                | document-model         |
| N/A (new)                       | `<ModelName> { createDocument(...) }`                                          | document-model         |
| N/A (new)                       | `<ModelName> { <operationName>(documentIdOrSlug, input) }`                     | document-model         |

## Migrating custom subgraphs

### Legacy pattern

Custom subgraphs exported a `resolvers` object and a `typeDefs` string, using `ctx.driveServer` for data access:

```typescript
// Legacy custom subgraph
import { GraphQLResolverMap } from "@apollo/subgraph/dist/schema-helper";
import { Context } from "../types";

export const typeDefs = `
  type Query {
    myCustomQuery(driveId: String!): [String!]!
  }
`;

export const resolvers: GraphQLResolverMap<Context> = {
  Query: {
    myCustomQuery: async (_parent, args, ctx: Context) => {
      const drive = await ctx.driveServer.getDrive(args.driveId);
      // ... process drive data
      return results;
    },
  },
};
```

### v6 pattern

Custom subgraphs now use `getResolvers(subgraph: BaseSubgraph)` and access data through the reactor client halves on the resolver context: `ctx.clients.read` in every resolver, `ctx.clients.write` in Mutation fields only:

```typescript
// v6 custom subgraph — subgraphs/my-custom/resolvers.ts
import type { BaseSubgraph, Context } from "@powerhousedao/reactor-api";

export const getResolvers = (subgraph: BaseSubgraph) => {
  return {
    Query: {
      myCustomQuery: async (
        _parent: unknown,
        args: { driveId: string },
        ctx: Context,
      ) => {
        const children = await ctx.clients.read.getOutgoingRelationships(
          args.driveId,
          "child",
        );
        // ... process documents
        return results;
      },
    },
  };
};
```

```typescript
// v6 custom subgraph — subgraphs/my-custom/schema.ts
import { gql } from "graphql-tag";
import type { DocumentNode } from "graphql";

export const schema: DocumentNode = gql`
  type Query {
    myCustomQuery(driveId: String!): [String!]!
  }
`;
```

Generate the scaffolding with:

```bash
ph generate subgraph --name my-custom
```

### Convert a subgraph with `ph migrate`

`ph migrate --subgraphs` converts a subgraph that extends `BaseSubgraph` into a class that extends `Subgraph`. Preview the change first:

```bash
ph migrate --subgraphs --dry-run
ph migrate --subgraphs
```

The converted subgraph serves the same schema. The conversion also moves the subgraph off `reactorClient`:

- A resolver reads through `ctx.clients.read`. The conversion adds a `ctx: Context` parameter when the resolver has none, and reuses the context parameter it has, whatever its name. A `const` alias such as `const client = subgraph.reactorClient` that only reads takes the read half too.
- A resolver writes through `ctx.clients.write` when its field only resolves during a mutation: a `Mutation` field, or a field of a type that only a mutation returns. A write such as `create` or `execute` becomes the write call, followed by `.document()` on its handle, so it returns the document as before.
- Code outside the resolvers reads through `readClient`: `onSetup`, the helpers declared in the resolver factory, and a function in `index.ts` whose parameter is typed `BaseSubgraph`, `Subgraph` or the subgraph's class.
- `resolvers.ts` is removed when nothing else imports it and it runs no code as it loads. What the resolvers read from it moves into `index.ts`, and its imports take the place of the import of `getResolvers`, so every module still loads in the same order. Otherwise the file stays, and the note says why.
- `lib.ts` is removed when it still holds only the scaffold's comment and nothing imports it.

These uses stay on `reactorClient`, and `ph migrate` lists each one in a note. Rewrite them by hand before 6.5 removes `reactorClient`:

| Use | Hand step |
| --- | --- |
| A write in a field a query or subscription can resolve, in `onSetup`, or in a helper the resolvers call | Move the write into the resolver of a `Mutation` field, or pass the helper `ctx.clients.write` from it. `ctx.clients.write` fails outside a mutation. |
| A write in a `Mutation` field whose context parameter is shadowed, or gathered into a rest parameter | Write through that field's `ctx.clients.write`. |
| `reactorClient` passed to a helper, stored or compared, or an alias of it that also writes | Pass the helper `ctx.clients.read`, or `ctx.clients.write` in a mutation. |
| A write that passes an `AbortSignal`, or an `execute` that passes a subject | Call `ctx.clients.write` with the arguments up to the signal, then read back with `handle.document(undefined, signal)`, or `handle.document({ subject }, signal)` for a subject. |
| A method with no exact counterpart on the write half: `createAsync`, `createEmptyAsync`, `executeAsync`, `createDocumentInDrive`, `moveRelationship` | Rewrite the call with the write half's methods. |
| `reactorClient.drives` writes | Use `ctx.clients.write.drives`. |
| `reactorClient` in another file of the subgraph's folder, including tests | A test that constructs the subgraph with a `reactorClient` now passes `clients` on the resolver context. The note lists every line that names `reactorClient`, so it can include a test's own mock. |
| A helper outside the subgraph's folder that the subgraph passes itself to | `ph migrate` doesn't read that code, and lists each call. If the helper reads `reactorClient`, have it take `ctx.clients.read`, `ctx.clients.write` in a mutation, or the subgraph's `readClient`. |

### Key differences

| Aspect               | Legacy                          | v6                                              |
| -------------------- | ------------------------------- | ----------------------------------------------- |
| Data access          | `ctx.driveServer`               | `ctx.clients.read` / `ctx.clients.write`        |
| Schema format        | Template literal string         | `gql` tagged template (`DocumentNode`)          |
| Resolver export      | `export const resolvers`        | `export const getResolvers = (subgraph) => ...` |
| Relational DB access | Not available                   | `subgraph.relationalDb`                         |
| Attachments          | Not available                   | `subgraph.attachmentsFor(ctx)`                  |
| File structure       | `resolvers.ts` + `type-defs.ts` | `resolvers.ts` + `schema.ts` + `index.ts`       |
| Registration         | Manual                          | Automatic via `ph generate`                     |

## Migration checklist

- [ ] Update all GraphQL client queries that target `/graphql/document-drive` to use `/graphql/r` or the appropriate document-model subgraph
- [ ] Replace `drive` queries with `document(idOrSlug)` or `findDocuments`
- [ ] Replace strand-based sync (`registerPullResponderListener`, `system.sync.strands`) with `touchChannel` + `pollSyncEnvelopes`
- [ ] For real-time updates, use `documentChanges` subscription instead of polling strands
- [ ] Migrate custom subgraphs to `getResolvers(subgraph: BaseSubgraph)` pattern
- [ ] Replace `ctx.driveServer` calls with `ctx.clients.read` (queries) and `ctx.clients.write` (mutations) methods
- [ ] Update schema files from plain strings to `gql` tagged templates
- [ ] Regenerate custom subgraph scaffolding with `ph generate subgraph --name <name>`
