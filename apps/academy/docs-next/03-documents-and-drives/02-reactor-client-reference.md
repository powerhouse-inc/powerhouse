---
title: Reactor client reference
description: The reads and writes of the reactor client, the write handle, jobs and subscriptions, and where subgraphs, processors, and editors get a client. Read it to look up a method before you call it.
---

# Reactor client reference

The reactor client is how project code reads and changes documents. It has two halves: the read client, which answers from the read models and never writes, and the write client, which submits jobs. [How the reactor stores documents](01-how-the-reactor-stores-documents.md) explains the path a write takes.

## Where code gets a client

| Code | Reads | Writes |
| --- | --- | --- |
| Subgraph resolver | `request.clients.read` | `request.clients.write`, in a mutation only |
| Subgraph `onSetup()` | `this.readClient` | None |
| Processor factory | `module.read` | `module.dispatch`: `execute`, `createInDrive` and `deleteDocument` |
| Editor or drive app | `useReactorClient()?.read` | `useReactorClient()?.write` |

`useReactorClient()` from `@powerhousedao/reactor-browser` returns `undefined` until Connect has a client. Its halves hold a subset of the methods below: reads `get`, `getMany`, `find`, `getOperations`, `subscribe`, `getJobStatus`, `waitForJob` and `drives`, and writes `execute`, `create` and `deleteDocument`. `getFullReactorClient()` from the same package returns the full client, or `undefined` when Connect has none.

The full client also has the read methods at its top level, `read` and `write` for the halves, and `drives`, which waits for each drive write to finish. Its top-level writes that `client.write` also has, such as `client.execute`, `client.create`, `client.rename` and the relationship methods, are deprecated. Write through `client.write`. `undo`, `redo`, the `*Async` methods and `evaluateActions` stay on the full client.

The types are exported by `@powerhousedao/reactor`: `IReactorReadClient`, `IReactorWriteClient`, `IReactorClient`, `WriteHandle` and `JobInfo`.

## Common parameters

| Parameter | Type | Meaning |
| --- | --- | --- |
| `identifier` | `string` | A document id or slug. `getMany` takes ids only. |
| `branch` | `string` | The branch. Documents use `"main"`. |
| `view` | `ViewFilter` | `{ branch?, scopes?, revision?, subject? }`. `scopes` limits the scopes returned. `subject` names who the read is for; it defaults to the client's signer. |
| `paging` | `PagingOptions` | `{ cursor, limit }`. A paged result has `results`, and `nextCursor` while more pages exist. Pass `{ cursor: nextCursor, limit }` to read the next page. Some reads also return `next()`, which reads it for you. |
| `signal` | `AbortSignal` | Cancels the call. |
| `consistencyToken` | `ConsistencyToken` | The read waits until the read models hold every operation the token names. Take it from a write receipt. |

## Reads

For a lookup by a field or a computed key, [read an index](09-read-an-index.md). Use `supportsModelIndexes(client.read)` to check for `queryIndex`, `inspectIndexes`, `explainIndex`, and `subscribeIndex`.

| Method | Returns |
| --- | --- |
| `get(identifier, view?, signal?, consistencyToken?)` | One document. |
| `getMany(ids, view?, signal?, consistencyToken?)` | Documents in the order of `ids`. Throws when an id names no document. |
| `find(search, view?, paging?, signal?, consistencyToken?)` | A page of documents. `search` is `{ type?, parentId?, ids?, slugs? }`; each field narrows the result. |
| `isServed(identifier, view?, signal?)` | `true` when `find` would return the document. |
| `resolveIdOrSlug(identifier, view?, signal?, consistencyToken?)` | The document's id. |
| `getOperations(identifier, view?, filter?, paging?, signal?)` | A page of the document's operations. |
| `getDocumentModelModules(namespace?, paging?, signal?)` | A page of the document model modules the reactor holds. |
| `getDocumentModelModule(documentType)` | The latest module of a document type. |
| `getDocumentModelModuleForDocument(document)` | The module of the version the document is at. Use it when you hold the document. |
| `newDocument(documentType, options?, signal?)` | A new document that is not stored yet. Pass it to `write.create` or `write.drives.addFile`. |
| `getJobStatus(jobId, signal?)` | The job as it stands. |
| `waitForJob(jobId, signal?)` | The job once it is `READ_READY` or `FAILED`. A failed job resolves. |
| `subscribe(search, callback, view?)` | A function that stops the subscription. |
| `drives.getNode`, `drives.listNodes` | Drive nodes. See [Manage drive nodes](03-manage-drive-nodes.md). |

Relationship reads are on [Relate documents](04-relate-documents.md).

`get` returns the document's header and state. Its `operations` can be empty; read the history with `getOperations`.

## Writes

Each write resolves when the reactor accepts its job and returns a `WriteHandle`.

| Method | Does |
| --- | --- |
| `execute(identifier, branch, actions, signal?)` | Signs the actions and submits them on one document. |
| `executeBatch({ jobs }, signal?)` | Submits jobs on several documents. Each job has `key`, `documentId`, `scope`, `branch`, `actions` and `dependsOn`, a list of keys of jobs that must finish first. Returns `handles` keyed by job key and `written` and `readable` for the whole batch. |
| `create(document, parentIdentifier?, signal?)` | Stores a document from `read.newDocument`. With a parent, it also adds a `"child"` relationship from the parent. |
| `createEmpty(documentType, options?, signal?)` | `create` for the document that `newDocument` builds. |
| `rename(identifier, name, branch?, signal?)` | Sets the document's name. |
| `setPreferredEditor(identifier, editor, branch?, signal?)` | Sets or, with `null`, clears the editor Connect opens the document with. |
| `upgradeDocument(identifier, toVersion?, options?, signal?)` | Upgrades the document to a newer version of its model, the latest by default. See [Add a version](../02-document-models/07-add-a-version.md). |
| `isDocumentIdTaken(id, signal?)` | `true` when the id is in use. A deleted document's id stays taken. |
| `describe(identifier, branch?, signal?)` | The id, type, slug, branch and revision per scope, as the write path sees them. |
| `evaluateActions(identifier, branch, candidates, subject?, signal?)` | Whether the subject may run each candidate action, without running it. |

[Undo and redo](06-undo-and-redo.md), [Relate documents](04-relate-documents.md), [Delete a document](05-delete-a-document.md), and [Manage drive nodes](03-manage-drive-nodes.md) cover undo, redo, relationships, deletes, and drive writes.

## Write handles

| Member | Value |
| --- | --- |
| `jobId` | The job's id. Empty when the write needed no job. |
| `documentId` | The id of the document the write targets. For a create, the new document's id. |
| `written` | Resolves at `WRITE_READY` with a receipt. |
| `readable` | Resolves at `READ_READY` with a receipt. |
| `document(view?, signal?)` | Waits for `readable`, then reads the document. |

A receipt has `job`, the `JobInfo` at that stage, and `token`, the consistency token of the operations the job stored. `written` and `readable` reject with `JobFailedError` when the job fails.

`JobInfo` has `id`, `documentId`, `status`, `error` when the job failed, `result` with one outcome per action once the operations are stored, and `consistencyToken`.

## Subscribe to changes

`subscribe` calls the callback with a `DocumentChangeEvent` for each change to documents that match `search`:

```ts
const unsubscribe = read.subscribe({ type: "acme/invoice" }, (event) => {
  const ids = event.documents.map((document) => document.header.id);
  console.log(event.type, ids);
});
```

`event.type` is one of `"created"`, `"deleted"`, `"updated"`, `"parent_added"`, `"parent_removed"`, `"child_added"` and `"child_removed"`. `event.context` names the `parentId` and `childId` of a relationship change. The callbacks run after `READ_READY`, so a read inside one sees the change. Call `unsubscribe()` when the code that subscribed goes away.
