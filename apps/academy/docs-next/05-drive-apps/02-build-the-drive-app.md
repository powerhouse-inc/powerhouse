---
title: Build the drive app
description: Use a drive app's props, the `@powerhousedao/reactor-browser` hooks and functions for folders, nodes, navigation, drag and drop and document models, and its `config.ts`. Read it when you change what a drive app shows or does.
---

# Build the drive app

Connect renders a drive app on the drive's route. It passes the drive app three props, and the `@powerhousedao/reactor-browser` hooks inside the drive app read that route.

## Render the open document

| Prop | Value |
| --- | --- |
| `document` | The drive, a `powerhouse/document-drive` document. |
| `dispatch` | Applies drive actions to the drive. |
| `children` | The open document's editor, or `null` when a folder or the drive's root is open. |

Render `children` where the document goes, and the drive app's own view when it is `null`. This is the scaffold's `DriveExplorer`, shortened:

```tsx
// editors/todo-drive/components/DriveExplorer.tsx
import type { EditorProps } from "document-model";
import { DriveContents } from "./DriveContents.js";
import { FolderTree } from "./FolderTree.js";

export function DriveExplorer({ children }: EditorProps) {
  return (
    <div className="flex h-full">
      <FolderTree />
      <div className="flex-1 overflow-y-auto p-4">
        {children ?? <DriveContents />}
      </div>
    </div>
  );
}
```

## Read the drive, folders, and nodes

A node is a folder or a file in the drive. These hooks read the drive app's drive:

| Hook | Returns |
| --- | --- |
| `useSelectedDrive()` | `[drive, dispatch]` for the drive app's drive. |
| `useSelectedFolder()` | The open folder, or `undefined` at the drive's root. |
| `useSelectedNode()` | The open folder or document's node. |
| `useNodesInSelectedDrive()` | Every node in the drive. |
| `useNodesInSelectedDriveOrFolder()` | The nodes in the open folder, or at the drive's root, sorted by name. |
| `useNodesInSelectedFolder()` | The nodes in the open folder, or `undefined` at the drive's root. |
| `useDocumentsInSelectedDrive()` | The documents in the drive. |
| `useDocumentsInSelectedFolder()` | The documents in the open folder. At the drive's root, it returns none. |
| `useAllowedDocumentModelModules()` | The document models that `allowedDocumentTypes` allows. |

- To list what the user sees, use `useNodesInSelectedDriveOrFolder()`. `isFolderNodeKind(node)` and `isFileNodeKind(node)` tell folders from files.
- `getDriveName(drive)` returns the drive's `header.name`, or its `state.global.name` when the header has none.
- The scaffold's `FolderTree` uses `Sidebar` from `@powerhousedao/document-engineering`. `Folders` and `Files` use `FolderItem` and `FileItem` from `@powerhousedao/design-system/connect`.

## Find nodes and paths

| Hook | Returns |
| --- | --- |
| `useSelectedDriveId()` | The drive app's drive id. |
| `useSelectedDriveSafe()` | `[drive, dispatch]`, or `[undefined, undefined]` when no drive is open. `useSelectedDrive()` throws then. |
| `useNodeById(id)` | The node with that id in the drive. |
| `useFolderById(id)` | The folder with that id, or `undefined` when the node is a file. |
| `useParentFolderForSelectedNode()` | The open node's parent folder, or `undefined` at the drive's root. |
| `useSelectedNodePath()` | The nodes from the drive's root down to the open node, for breadcrumbs. |
| `useNodePathById(id)` | The same path for another node. |
| `useDriveById(id)` | `[drive, dispatch]` for any drive. It throws when no drive has that id. |

`Breadcrumbs` from `@powerhousedao/design-system/connect` renders the open node's path.

## Open a folder or document

```tsx
const setSelectedNode = useSetSelectedNode();

setSelectedNode(node); // opens a folder or a document
setSelectedNode(undefined); // opens the drive's root
```

`setSelectedNode` takes a node or a node's id. It navigates Connect's router, so Back, Forward and a reload land on the same node.

`useOpenNode()` returns the same function, typed to take a node. Both take options as a second argument: `{ replace: true }` replaces the current browser history entry, and `search` sets the query params the node opens with.

To leave a document, call the function that `useCloseNode(nodeId)` returns. It goes back to the entry the document was opened from. When there is none, such as after a deep link, it opens the document's folder, or the drive's root, in place of the current entry.

To render a node as a link, spread `useLinkProps(useNodeTarget(node))` on an `<a>`. It sets `href`, `onClick` and `aria-current`, so a plain click navigates in Connect and a modified click opens a new tab. [Load data and navigate in a route](../08-connect/03-load-data-and-navigate.md) covers links and navigation targets. `usePHNavigation()` returns the host's navigation itself, with `open(target, options)` and `location()`.

## Change the drive

Change folders and files with the functions of `@powerhousedao/reactor-browser`. Each one checks that the user may change documents, writes to the drive, and resolves once the drive has the change. [Check permissions in an editor](../04-editors/08-check-permissions.md) covers that check.

```tsx
// editors/todo-drive/components/NewFolderButton.tsx
import {
  addFolder,
  useSelectedDrive,
  useSelectedFolder,
} from "@powerhousedao/reactor-browser";

export function NewFolderButton() {
  const [drive] = useSelectedDrive();
  const folder = useSelectedFolder();

  return (
    <button
      type="button"
      onClick={() => void addFolder(drive.header.id, "New folder", folder?.id)}
    >
      New folder
    </button>
  );
}
```

| Function | Change |
| --- | --- |
| `addFolder(driveId, name, parentFolder?)` | Adds a folder with a new id, and returns its node. |
| `renameDriveNode(driveId, nodeId, name)` | Renames a document and its node in the drive. |
| `deleteNode(driveId, nodeId)` | Removes a node from the drive. |

`useNodeActions()` returns functions that work on the drive app's drive and take nodes, such as `onAddFolder(name, parentFolder)`, `onMoveNode(node, targetFolder)` and `onCopyNode(node, targetFolder)`. A `targetFolder` of `undefined` is the drive's root.

`showCreateDocumentModal(documentType)` opens Connect's create document dialog. The dialog adds the new document to the open folder and opens it.

`showDeleteNodeModal(nodeOrId)` asks the user to confirm, then deletes the node with `deleteNode`. Use it for a delete button, so the user can't delete a node with one click.

The `dispatch` prop applies drive actions too, but their creators come from `@powerhousedao/shared/document-drive`. A project has `@powerhousedao/shared` as a dev dependency, not a peer dependency. Use the `@powerhousedao/reactor-browser` functions instead, as [Offer routes from a package](../08-connect/13-offer-routes-from-a-package.md) advises.

## Drag nodes between folders

`FolderItem`, `FileItem` and `Breadcrumbs` already move nodes on drag and drop. To do the same in your own components, spread `useDragNode` on what the user drags, and `useDropNode` on a folder:

```tsx
// editors/todo-drive/components/NodeRow.tsx
import type { Node } from "@powerhousedao/shared/document-drive";
import {
  isFolderNodeKind,
  useDragNode,
  useDropNode,
} from "@powerhousedao/reactor-browser";

export function NodeRow({ node }: { node: Node }) {
  const { isDragging, ...dragProps } = useDragNode({
    srcId: node.id,
    parentId: node.parentFolder,
  });
  const { isDropTarget, ...dropProps } = useDropNode(node.id);
  const folderProps = isFolderNodeKind(node) ? dropProps : {};

  return (
    <li
      {...dragProps}
      {...folderProps}
      className={isDropTarget ? "bg-accent" : isDragging ? "opacity-50" : ""}
    >
      {node.name}
    </li>
  );
}
```

- `dragProps` holds `draggable` and the drag handlers.
- `useDropNode(targetId)` moves the dragged node into `targetId`. Pass the drive's id to move it to the root.
- A drop on the node itself or on its current folder does nothing.
- These hooks move nodes inside the drive app's drive. Connect's drop zone imports document files dropped from the computer with `useOnDropFile()`. To import files from your own code, see [Import and export documents](../03-documents-and-drives/08-import-and-export.md).

## List document models and editors

| Hook | Returns |
| --- | --- |
| `useDocumentTypes()` | The document types of `allowedDocumentTypes` in `config.ts`. When that list is empty, every type the loaded packages declare. |
| `useDocumentModelModules()` | Every document model of every loaded package, each version once. |
| `useSupportedDocumentTypesInReactor()` | The document type of each of those modules. A model with two versions appears twice. |
| `useEditorModulesForDocumentType(type)` | The editors for a document type, without drive apps. |

## Configure document types and drops

The scaffold's `editor.tsx` passes `editorConfig` from `config.ts` to `useSetPHAppConfig`:

```ts
// editors/todo-drive/config.ts
import type { PHAppConfig } from "@powerhousedao/reactor-browser";

export const editorConfig: PHAppConfig = {
  isDragAndDropEnabled: true,
  allowedDocumentTypes: ["my-project/todo"],
};
```

- `allowedDocumentTypes` sets the document models that `useAllowedDocumentModelModules()` returns, which the scaffold's create buttons list. It also limits the document files that the drop zone imports. An empty list allows every type.
- `isDragAndDropEnabled: false` turns off Connect's drop zone on the drive.

The documents a drive app reads carry no operations. To show history, see [Show operation history](../04-editors/04-show-operation-history.md).
