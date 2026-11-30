---
title: Delete a document
description: Delete a document with `deleteDocument`, choose whether its children go too, remove a file from a drive, and what a deleted document still keeps. Read it when code must delete documents.
---

# Delete a document

`write.deleteDocument(identifier, propagate?, signal?)` deletes a document. It submits one batch: the document's `DELETE_DOCUMENT`, the removal of every relationship that points at it, and, when you ask for it, the deletion of its children. The handle's job is the document's own delete. Its stages wait for the whole batch.

To remove a file from a drive, use `write.drives.removeNode(driveIdentifier, nodeId)` instead. It deletes the document and removes its file node from the drive. `deleteDocument` removes the drive's link to the document but not the file node. See [Manage drive nodes](03-manage-drive-nodes.md).

## Delete a document in a subgraph

The example runs in a subgraph mutation. Check write access on the document first. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

```ts
// subgraphs/invoices/index.ts
import { PropagationMode } from "@powerhousedao/reactor";

// in the array that getSchema returns
schema.mutation("invoicesDelete", {
  args: { documentId: ph.String({ required: true }) },
  type: ph.Boolean({ required: true }),
  resolve: async ({ args, request, subgraph }) => {
    const handle = await subgraph.assertCanWrite(args.documentId, request);
    const deleted = await request.clients.write.deleteDocument(
      handle.fetchIdentifier,
      PropagationMode.Cascade,
    );
    await deleted.readable;
    return true;
  },
}),
```

## Choose what happens to the children

`propagate` decides what happens to the documents that the deleted document links to with `"child"` relationships:

| Value | Children |
| --- | --- |
| `PropagationMode.None`, the default | Stay. They lose the link to the deleted document. |
| `PropagationMode.Cascade` | Are deleted when no other document holds them as a child. The rule repeats down the tree. |

Children are deleted before their parents. A child that another document still holds as a child stays.

## Delete several documents

`write.deleteDocuments(identifiers, propagate?, signal?)` deletes each document as `deleteDocument` would and returns one handle per document, in order. Wait for each handle's `readable`.

A processor deletes through `module.dispatch.deleteDocument(documentId, propagate?)`, where `propagate` is `"none"` or `"cascade"`. It resolves when the reactor accepts the job and returns the job's `id` and `status`.

## What a deleted document keeps

Deleting adds an operation. It doesn't erase the document's history.

- `find` leaves the document out. A subscriber gets a `"deleted"` event.
- On most reactors, `read.get` of the deleted document throws as for a missing document. A reactor that runs with document decisions turned on returns the state at deletion instead, with `state.document.isDeleted` set to `true`.
- The id stays taken: `write.isDocumentIdTaken(id)` returns `true`, and a new document can't use it.
- A write to the deleted document fails with `DocumentDeletedError`.
- A processor that receives the `DELETE_DOCUMENT` operation should erase the rows it keeps for the document. See [How processors work](../07-processors/01-how-processors-work.md).

To erase a document's operations, Switchboard purges it as part of an erasure request. A purge leaves one `PURGE_DOCUMENT` operation in place of the history. Project code can't start a purge through the reactor client. See [Handle privacy requests](../11-hosts/12-handle-privacy-requests.md).
