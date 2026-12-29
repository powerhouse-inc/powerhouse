---
title: Document model subgraphs
description: The subgraph Switchboard generates for each document model, its path, its typed queries and mutations, the error a rejected action returns, and how to turn the generated subgraphs off with `DOCUMENT_MODEL_SUBGRAPHS_ENABLED`. Read it to call a document model's operations over GraphQL with typed inputs.
---

# Document model subgraphs

Switchboard serves one generated subgraph per document model it loads, the project's included. The subgraph types the model's state and the inputs of its operations, where the reactor subgraph at `/graphql/r` takes them as JSON. See [Read documents over GraphQL](02-read-documents-over-graphql.md) and [Write documents over GraphQL](06-write-documents-over-graphql.md).

## Name and path

The subgraph's name is the document model's `name` in kebab case, and its path is `/graphql/<name>`. A `TodoList` model gets `/graphql/todo-list`. Its fields are also part of the supergraph at `/graphql`.

Inside the schema, the model's name in Pascal case starts the names of the subgraph's own types, such as `TodoList_FullState` and `TodoListMutationResult`, so the subgraphs of two models don't collide in the supergraph. Shared types, such as `Revision` and the scalars, keep their names.

A project's own subgraph can't take a document model's subgraph name. See [Create a subgraph](../06-subgraphs/01-create-a-subgraph.md).

## Queries

Every query hangs off one field named after the model:

| Field | Returns |
| --- | --- |
| `document(idOrSlug, view)` | The document and the ids of its children. |
| `documents(paging)` | A page of the model's documents. |
| `findDocuments(search, view, paging)` | A page of the model's documents, filtered by `search.parentId`. |
| `documentOutgoingRelationships`, `documentIncomingRelationships` | The documents a relationship links to the document, by `relationshipType`. |

A document's `state` has four scopes. `global` has the type of the model's global state. `local` has the type of its local state, or is a JSON object when the model declares none. `auth` is a JSON object, and `document` holds the document's version and hash settings. For the `TodoList` model that `ph generate document-model --name TodoList` scaffolds, whose global state holds `items`:

```graphql
query TodoList($id: String) {
  TodoList {
    document(idOrSlug: $id) {
      document {
        id
        name
        state {
          global {
            items {
              id
              label
            }
          }
        }
      }
    }
  }
}
```

## Mutations

Every mutation hangs off the model's field too:

| Field | Does |
| --- | --- |
| `createDocument(name, parentIdOrSlug, slug, preferredEditor, initialState)` | Creates a document with a name, under a parent such as a drive, with an optional initial state per scope. |
| `createEmptyDocument(parentIdOrSlug)` | Creates a document with the model's initial state. |
| `<operation>(documentIdOrSlug, input)` | Applies one action of the operation and returns the document. The field is the operation's name in camel case: `ADD_ITEM` becomes `addItem`. |
| `<operation>Async(documentIdOrSlug, input)` | Submits the action and returns the job id. Follow it with `jobStatus` on `/graphql/r`, whose `result` holds the action's outcome. See [Write documents over GraphQL](06-write-documents-over-graphql.md#read-each-actions-outcome). |

`input` takes the operation's input type, so Switchboard checks it against the schema before it applies anything:

```graphql
mutation AddItem($id: String, $input: TodoList_AddItemInput!) {
  TodoList {
    addItem(documentIdOrSlug: $id, input: $input) {
      id
      revisionsList {
        scope
        revision
      }
    }
  }
}
```

When the input has no required field, or each required field has a default, you can leave `input` out. It then means `{}`, and the fields' defaults apply. In the schema, such an argument has a default, as in `input: TodoList_ClearItemsInput! = {}`.

The input type's name is the model's name, an underscore, and the input type of the operation's definition. Read the exact names in `/explorer`, or with the `reactor-mcp` tool `getDocumentModelSchema`. See [Work with documents through `reactor-mcp`](../01-get-started/05-work-with-documents.md).

Each field checks the caller as the reactor subgraph does. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

## Handle a rejected action

When the operation's reducer throws, `<operation>` returns a GraphQL error with the reducer's message. The document's history keeps the operation. Adding an item whose id exists to a base-reducer 3 document, the default for documents a reactor creates, returns:

```json
{
  "errors": [
    {
      "message": "Item item-1 is already in the list.",
      "path": ["TodoList", "addItem"],
      "extensions": {
        "code": "OPERATION_REJECTED",
        "serviceName": ":graphql/todo-list"
      }
    }
  ],
  "data": null
}
```

On a base-reducer 2 document, `extensions` names the error that the model declares:

```json
{
  "code": "DUPLICATE_ITEM",
  "errorName": "DuplicateItem",
  "serviceName": ":graphql/todo-list"
}
```

A reducer error without a declared code is `OPERATION_REJECTED` on both. `serviceName` is there when the request goes to the supergraph at `/graphql`. In TypeScript, the error's `is()` matches the second form, as in `DuplicateItem.is(errors[0])`. See [Operation errors](../02-document-models/05-operation-errors.md).

## Turn the generated subgraphs off

Switchboard generates the subgraphs by default. To serve none, start Switchboard with `DOCUMENT_MODEL_SUBGRAPHS_ENABLED=false`. Only the values `true` and `false` count, and any other value keeps the default. The reactor subgraph and the project's own subgraphs stay.

When a package adds or removes a document model while Switchboard runs, Switchboard adds or removes its subgraph. See [Install packages at runtime](05-install-packages-at-runtime.md).
