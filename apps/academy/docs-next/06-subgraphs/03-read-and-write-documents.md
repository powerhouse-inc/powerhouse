---
title: Read and write documents in a resolver
description: Read documents with `request.clients.read`, dispatch actions with `request.clients.write` in a mutation, wait for the write, report a rejected action as a GraphQL error, create a document in a drive, resolve a slug to an id, and set up and release a subgraph. Read it when a subgraph resolver reads or changes documents.
---

# Read and write documents in a resolver

A resolver reads and writes documents through `request.clients`, the reactor clients Switchboard puts on each request:

- `request.clients.read` is always there.
- `request.clients.write` is there while a mutation runs. A query or a subscription that reads it fails with `WriteClientUnavailableError`, which names the field.

Check the caller's access before you read or write a document the caller names. The `assertCan*` methods return a handle, and `handle.fetchIdentifier` is the identifier to read or write with. See [Check the caller in a subgraph](04-authorization.md).

The examples are entries of the array that `getSchema` returns. They use the `TodoList` document model that `ph generate document-model --name TodoList` scaffolds, with its `addItem` operation, and these imports:

```ts
// subgraphs/todo-search/index.ts
import { rejectionGraphQLError } from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { GraphQLError } from "graphql";
import { TodoList } from "../../document-models/todo-list/index.js";
import { DuplicateItem } from "../../document-models/todo-list/v1/errors.js";
```

See [Use a document model in code](../02-document-models/08-use-a-document-model-in-code.md) for the model's `actions` and `utils`.

## Read documents

| Call | Returns |
| --- | --- |
| `read.get(identifier)` | One document. `identifier` is its id or slug. |
| `read.getMany(ids)` | Documents by id, in the order given. It throws when an id names no document. Slugs don't work here. |
| `read.find({ parentId, type })` | The children of a document, such as the documents in a drive. `type` keeps the documents of one type. It returns one page, with `results`, and `next()` while more pages exist. |

The documents come back as `PHDocument`. To read a model's state with its types, check the document with the model's `utils.isDocumentOfType`:

```ts
schema.query("todoSearchItemCount", {
  args: { documentId: ph.String({ required: true }) },
  type: ph.Int({ required: true }),
  resolve: async ({ args, request, subgraph }) => {
    const handle = await subgraph.assertCanRead(args.documentId, request);
    const document = await request.clients.read.get(handle.fetchIdentifier);
    if (!TodoList.utils.isDocumentOfType(document)) {
      throw new GraphQLError("The document is not a todo list.");
    }
    return document.state.global.items.length;
  },
}),
```

## Dispatch actions in a mutation

Build actions with the model's action creators, and pass them to `write.execute(identifier, branch, actions)`. The branch is `"main"`.

```ts
schema.mutation("todoSearchAddItem", {
  args: {
    documentId: ph.String({ required: true }),
    id: ph.OID({ required: true }),
    label: ph.String({ required: true }),
  },
  type: ph.Boolean({ required: true }),
  resolve: async ({ args, request, subgraph }) => {
    const handle = await subgraph.assertCanWrite(args.documentId, request);
    const write = await request.clients.write.execute(
      handle.fetchIdentifier,
      "main",
      [TodoList.actions.addItem({ id: args.id, label: args.label })],
    );
    const { job } = await write.readable;
    const rejected = job.result?.actions.find(
      (action) => action.kind !== "applied",
    );
    if (rejected) throw rejectionGraphQLError(rejected);
    return true;
  },
}),
```

`execute` resolves once Switchboard accepts the job. The handle it returns has three stages to wait for:

| Stage | Resolves when |
| --- | --- |
| `write.written` | The operations are in the document's history. |
| `write.readable` | The read models hold the operations, so a read sees them. |
| `write.document()` | After `readable`, with the updated document. |

A stage rejects with `JobFailedError` when the job fails. That includes a write the document's policy denies. Nothing is stored then. To answer it with `FORBIDDEN`, catch the error and check that `error.job.error?.name` is `"AuthorizationDeniedError"`.

A reducer error doesn't fail the job. The operation is stored with its error, and the job completes. `job.result.actions` holds one outcome per action. `kind` is `"applied"`, or `"reducer-error"` with `message`, and a declared error's `name` and `code` when the outcome has them. The type also has `"denied"`, which a new write doesn't get. `job.result.allApplied` is `false` when any action was not applied.

## Report a rejected action

`rejectionGraphQLError(outcome)` makes a GraphQL error from an outcome that isn't `"applied"`. The client gets the reducer's message with these `extensions`:

| Outcome | `code` | `errorName` |
| --- | --- | --- |
| An error the model declares | The error's code, such as `DUPLICATE_ITEM` | The error's name, such as `DuplicateItem` |
| A reducer error without a declared code | `OPERATION_REJECTED` | None |

On a base-reducer 3 document, the default for documents a reactor creates, the outcome of a declared error has only `message`, so the client gets `OPERATION_REJECTED`. See [Operation errors](../02-document-models/05-operation-errors.md).

To treat one declared error differently, test the outcome with the error's `is()`. On a base-reducer 3 document it returns `false`.

```ts
// Before `throw rejectionGraphQLError(rejected)`: an item that exists is not a failure.
if (DuplicateItem.is(rejected)) return false;
```

`is()` compares the error's name and code, not the document type. Another model can declare an error with the same name and code. Test only the outcomes of a document whose model declares the error.

## Throw a model's error from a resolver

To send the declared code whatever the document's base-reducer version is, check the rule before you dispatch, and throw the model's error:

```ts
// In the resolver of `todoSearchAddItem`, before `write.execute`
const document = await request.clients.read.get(handle.fetchIdentifier);
if (!TodoList.utils.isDocumentOfType(document)) {
  throw new GraphQLError("The document is not a todo list.");
}
if (document.state.global.items.some((item) => item.id === args.id)) {
  throw new DuplicateItem(`Item ${args.id} is already in the list.`);
}
```

The client gets `code: "DUPLICATE_ITEM"` and `errorName: "DuplicateItem"` in `extensions`. Another write can land between the read and the dispatch, so keep the check of the outcome.

## Create a document in a drive

Get a new document from `read.newDocument(documentType)`, then add it to a drive with `write.drives.addFile(driveIdentifier, document)`. Adding a file writes to the drive, so check write access on the drive.

```ts
schema.mutation("todoSearchCreateList", {
  args: {
    driveId: ph.String({ required: true }),
    name: ph.String({ required: true }),
  },
  type: ph.String({ required: true }),
  resolve: async ({ args, request, subgraph }) => {
    const drive = await subgraph.assertCanWrite(args.driveId, request);
    const document = await request.clients.read.newDocument("acme/todo-list", {
      name: args.name,
    });
    const write = await request.clients.write.drives.addFile(
      drive.fetchIdentifier,
      document,
    );
    await write.readable;
    return write.documentId;
  },
}),
```

Replace `"acme/todo-list"` with your model's document type. `write.documentId` is the id of the new document.

## Get the document's id from a slug

A caller can name a document by id or by slug. To key your own data by the document's id, such as rows of a processor's table, resolve the argument first:

- `subgraph.resolveCanonicalDocumentId(identifier, request)` returns the document's id. It remembers the answer for the rest of the request. When the identifier names no document, or names two, it throws `ForbiddenError`, so a caller can't use it to find out which documents exist.
- `subgraph.withCanonicalDocumentId(args, request)` returns a copy of `args` whose `documentId` is the resolved id.

```ts
// subgraphs/todo-search/index.ts, in a resolver
const { documentId } = await subgraph.withCanonicalDocumentId(args, request);
```

Neither checks access. Call an `assertCan*` method too. See [Check the caller in a subgraph](04-authorization.md).

## Share code between resolvers and setup

`subgraph.clientsOf(request)` returns `request.clients`. When `request` is `undefined`, it returns clients that read through `this.readClient` and have no write client. Use it in a method of the class that both a resolver and setup code call.

## Read at setup

To read documents before the subgraph serves requests, override `async onSetup()` in the class and read through `this.readClient`. It has the methods of `request.clients.read`. Setup runs outside a request, so it has no `request.clients` and no caller.

## Release resources

Switchboard calls `async onDisconnect()` when it replaces the subgraph, as when Vetra loads the project's changed code, and when it removes the subgraph's package. Override it to release what `onSetup` started, such as timers or HTTP routes. See [Add HTTP routes and webhooks](06-add-http-routes-and-webhooks.md).

## Reach the sync manager

`this.syncManager` is the Switchboard's sync manager. It holds the remotes that the Switchboard syncs drives with. See [Sync drives](../03-documents-and-drives/07-sync-drives.md).
