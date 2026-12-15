---
title: Define a subgraph's schema
description: Declare a subgraph's queries, mutations, subscriptions and types in `getSchema` with the entry builders and `ph` descriptors, and report errors from resolvers. Read it when you add or change a field of a subgraph.
---

# Define a subgraph's schema

A subgraph is a class that extends `Subgraph` from `@powerhousedao/reactor-api`. Its static `getSchema` returns entries, and Switchboard builds the GraphQL schema and the resolvers from them. You write no SDL.

## Write the class

This example serves the items of a to-do list whose label contains a text. `TodoList` is the document model that `ph generate document-model --name TodoList` scaffolds in the same project, with its `items` list.

```ts
// subgraphs/todo-search/index.ts
import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { TodoList } from "../../document-models/todo-list/index.js";
import { TodoSearchItem } from "./schema.js";

export class TodoSearchSubgraph extends Subgraph {
  static override readonly subgraphName = "todo-search";

  static override getSchema(
    schema: SchemaBuilder<TodoSearchSubgraph>,
  ): readonly SubgraphSchemaEntry<TodoSearchSubgraph>[] {
    return [
      schema.query("todoSearchItems", {
        args: {
          documentId: ph.String({ required: true }),
          text: ph.String({ required: true }),
        },
        type: ph.list(ph.ref(TodoSearchItem, { required: true }), {
          required: true,
        }),
        resolve: async ({ args, request, subgraph }) => {
          const handle = await subgraph.assertCanRead(args.documentId, request);
          const document = await request.clients.read.get(
            handle.fetchIdentifier,
          );
          if (!TodoList.utils.isDocumentOfType(document)) return [];
          return document.state.global.items.filter((item) =>
            item.label.includes(args.text),
          );
        },
      }),
    ];
  }
}
```

The rules the class follows:

- `subgraphName` is lowercase kebab-case, and a string literal. It is the route segment, and Switchboard never normalizes it.
- `getSchema` returns at least one entry.
- Type `schema` as `SchemaBuilder<YourClass>`. Each resolver's `subgraph` parameter then has your class's type. Put shared code in methods of the class, and call them through `subgraph`.
- Don't assign `name`, `typeDefs`, `resolvers` or `hasSubscriptions`. The constructor sets them from `getSchema`, and Switchboard refuses an instance that changes them.

## Declare the types

Declare the types in `schema.ts` with the `ph` builders from `document-model`, the same builders a document model's state uses. The full list is in the [State schema reference](../02-document-models/09-state-schema-reference.md).

```ts
// subgraphs/todo-search/schema.ts
import { ph } from "document-model";

export const TodoSearchItem = ph.object("TodoSearchItem", {
  fields: {
    id: ph.OID({ required: true }),
    label: ph.String({ required: true }),
    done: ph.Boolean({ required: true }),
  },
});
```

- `ph.object`, `ph.input`, `ph.enum`, `ph.union` and `ph.interface` declare named types. Refer to one from a field with `ph.ref(Type)`.
- `ph.list(item)` declares a list. `{ required: true }` makes a field or a list non-null.
- Field options also take `description`, `deprecated` and `defaultValue`.
- `hostScalars` from `document-model` holds scalars that only Switchboard declares, such as `hostScalars.JSONObject()`. A subgraph may use them. A document model may not.

Give each type and root field a name no other subgraph uses, such as a name that starts with the subgraph's name. When a root field, or a type with a different definition, is already in the supergraph, Switchboard leaves your subgraph out of `/graphql` and logs `Excluding subgraph todo-search from the supergraph`. The subgraph's own route still serves it.

## Add entries

| Builder | Declares |
| --- | --- |
| `schema.query(name, { args, type, resolve })` | A `Query` field. |
| `schema.mutation(name, { args, type, resolve })` | A `Mutation` field. Only a mutation gets `request.clients.write`. |
| `schema.subscription(name, { args, type, subscribe, resolve })` | A `Subscription` field. `subscribe` returns an `AsyncIterable`. Without `resolve`, each event is `{ [name]: value }`. |
| `schema.field(Type, name, { args, type, resolve })` | A field of an object type that `resolve` computes from `parent`. |
| `schema.resolveType(Type, resolveType)` | How to tell the object type of an interface or union value. Return the type name. |
| `schema.type(Type)` | A type that no field reaches, such as an object type that only an interface leads to. |
| `schema.root("query", { description })` | The description of a root type. |
| `schema.entity(Type, { key })` | An Apollo Federation entity with `@key(fields: key)`. |

The field builders take `description` and `deprecated` as well.

Clients receive a `schema.subscription` field over WebSocket, with the `graphql-ws` protocol, at `/graphql/subscriptions`. That one URL serves every subgraph: Switchboard sends each operation to the subgraph whose `Subscription` type has its fields. Clients can also use server-sent events: a `POST` to the subgraph's URL plus `/stream`, with `Accept: text/event-stream`. See [Subscribe to changes](../12-switchboard-api/04-subscribe-to-changes.md).

A resolver receives one object:

| Property | Value |
| --- | --- |
| `args` | The arguments, with defaults applied. |
| `parent` | The parent value for `schema.field`, the event for a subscription's `resolve`, `undefined` otherwise. |
| `request` | The request context: `request.clients`, `request.user`, `request.headers`. |
| `info` | The GraphQL resolve info. |
| `subgraph` | The subgraph instance Switchboard serves. |

`request` is how a resolver reads and writes documents, and how it knows the caller. See [Read and write documents in a resolver](03-read-and-write-documents.md) and [Check the caller in a subgraph](04-authorization.md).

## Report errors

A resolver that throws sends a GraphQL error to the client. To give it a code, throw a `GraphQLError` from `graphql` with `extensions.code`. For access errors, throw `ForbiddenError` (code `FORBIDDEN`) or `AuthenticationRequiredError` (code `UNAUTHENTICATED`) from `@powerhousedao/reactor-api`.

```ts
import { GraphQLError } from "graphql";

throw new GraphQLError("No todo list has this id.", {
  extensions: { code: "TODO_LIST_NOT_FOUND" },
});
```

A resolver can also throw an error that a document model declares. The client gets its code and name. See [Throw a model's error from a resolver](03-read-and-write-documents.md#throw-a-models-error-from-a-resolver).

`SubgraphError` is the error Switchboard throws when it refuses a subgraph class or instance. The message names each problem by code. For example, `PH-SG-RESOLVER-MISSING` means an entry has no `resolve` where it needs one. `PH-SG-NAME-INVALID` means `subgraphName` is not lowercase kebab-case.

`ph model check` loads the project's `Subgraph` classes and reports these problems before Switchboard does. It also reports a name another subgraph holds (`PH-SG-NAME-RESERVED`). See [Check your work](../01-get-started/07-check-your-work.md).
