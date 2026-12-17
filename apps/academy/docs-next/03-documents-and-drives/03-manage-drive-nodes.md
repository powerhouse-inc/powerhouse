---
title: Manage drive nodes
description: Add files and folders to a drive, and move, copy, rename, remove and list its nodes with `drives` on the reactor client. Read it when a subgraph, processor or script changes what a drive holds.
---

# Manage drive nodes

A drive is a document whose state lists file nodes and folder nodes. Each file node is the entry of one document. The reactor also links each file's document to the drive with a `"child"` relationship. The `drives` member of the reactor client keeps the node list, the relationships, and the documents in step. Use it instead of dispatching drive actions yourself.

- `write.drives` returns a write handle for each change. See [Reactor client reference](02-reactor-client-reference.md#write-handles).
- `read.drives` reads nodes.
- On the full client, `client.drives` has the same methods, waits for each change to finish, and returns the result: the new document, the folder node, or the updated drive.

In a drive app, use the hooks on [Build the drive app](../05-drive-apps/02-build-the-drive-app.md). They call these methods and keep Connect's view of the drive current.

The examples run in a subgraph mutation, after a write check on the drive. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

## Add a file

Build the document with `read.newDocument(documentType, options)`, then add it:

```ts
const document = await request.clients.read.newDocument("acme/invoice", {
  name: "March",
});
const added = await request.clients.write.drives.addFile(
  drive.fetchIdentifier,
  document,
  folderId,
);
await added.readable;
```

`addFile(driveIdentifier, document, parentFolder?, signal?)` stores the document, links it to the drive, and then adds its file node. Omit `parentFolder` to add the file at the drive's root. `added.documentId` is the new document's id, which is also the file node's id.

## Add a folder

`addFolder(driveIdentifier, name, parentFolder?, signal?)` adds a folder node. The handle's `nodeId` is the new folder's id.

```ts
const folder = await request.clients.write.drives.addFolder(
  drive.fetchIdentifier,
  "Invoices",
);
await folder.readable;
return folder.nodeId;
```

## Change nodes

| Method | Does |
| --- | --- |
| `moveNode(driveIdentifier, nodeId, targetFolderId, signal?)` | Moves a node to another folder in the same drive. Pass `undefined` as `targetFolderId` to move it to the root. |
| `copyNode(driveIdentifier, nodeId, targetFolderId, signal?, options?)` | Copies a node, and a folder's whole subtree, into a folder. Each copied file gets a new id and a copy of its document. |
| `renameNode(driveIdentifier, nodeId, name, signal?)` | Renames a file node's document, then the node. The handle's `nodeId` is the node's id. |
| `removeNode(driveIdentifier, nodeId, signal?)` | Removes a node. A file node's document is deleted. A folder's file documents are deleted first, then the folder node. |
| `setPreferredEditorOnNode(nodeId, editor, signal?)` | Sets the editor Connect opens the node's document with. Pass `null` to clear it. |

A node id is the id of its document for a file node, and the folder's own id for a folder node.

For a step that a later step depends on, the method waits for the first step to finish before it submits the next. It throws the first step's error when that step fails. The handle it returns belongs to the last step.

## List nodes

| Method | Returns |
| --- | --- |
| `getNode(driveIdentifier, nodeId, signal?)` | One node. |
| `listNodes(driveIdentifier, parentFolder?, paging?, signal?)` | A page of nodes. |

`listNodes` filters by `parentFolder`:

- Omit it to list every node in the drive.
- Pass `null` to list the nodes at the root.
- Pass a folder id to list that folder's direct children.

A node has `id`, `name`, `kind` (`"file"` or `"folder"`) and `parentFolder`, which is `null` at the root. A file node also has `documentType`.

```ts
const page = await request.clients.read.drives.listNodes(
  drive.fetchIdentifier,
  null,
);
const files = page.results.filter((node) => node.kind === "file");
```

On Switchboard, a page holds 100 nodes when you omit `paging`. `page.nextCursor` is set while more nodes exist. To read every node, pass it back as `cursor` until it is `undefined`:

```ts
const nodes = [];
let cursor: string | undefined = "";
while (cursor !== undefined) {
  const page = await request.clients.read.drives.listNodes(
    drive.fetchIdentifier,
    undefined,
    { cursor, limit: 100 },
  );
  nodes.push(...page.results);
  cursor = page.nextCursor;
}
```

For the first page, omit `paging` or pass `cursor: ""`. Switchboard refuses a number such as `"0"` as a cursor.

A processor reads nodes through `module.read.drives`. It writes no nodes except through `module.dispatch.createInDrive(driveId, document, parentFolder?)`, which adds a file.

## Create a drive

`write.drives.create(input, signal?)` creates a drive. `input.global.name` is required. `id`, `slug`, `preferredEditor` and `global.icon` are optional. The handle's `documentId` is the drive's id.
