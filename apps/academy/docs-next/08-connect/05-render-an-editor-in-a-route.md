---
title: Render an editor or a drive app in a route
description: Show a document's editor, or a drive app, inside a page of your own with `EditorDocumentProvider` and `DriveProvider`. Read it when a Connect route renders an editor or a drive app itself.
---

# Render an editor or a drive app in a route

Connect renders the open document's editor and the drive's drive app on its own drive routes. To show an editor or a drive app on a page of your own, pass it its props and wrap it in the provider that its hooks read.

## Render an editor

A project route that renders an editor passes it `document` and `dispatch`. It wraps the editor in `EditorDocumentProvider` with the same pair. Inside the provider, `useSelectedDocument()`, `useSelectedDocumentSafe()`, `useSelectedDocumentId()` and `useSelectedDocumentOfType(documentType)` from `@powerhousedao/reactor-browser` return that document, so the editor's components read the right one. `useEditorModuleFor(document)` picks the editor for the document's type.

```tsx
// hosts/connect/routes/-components/hosted-editor.tsx
import {
  EditorDocumentProvider,
  useDocumentById,
  useEditorModuleFor,
} from "@powerhousedao/reactor-browser";

export function HostedEditor({ documentId }: { documentId: string }) {
  const [document, dispatch] = useDocumentById(documentId);
  const editor = useEditorModuleFor(document);
  if (!document || !editor) return null;
  const Editor = editor.Component;
  return (
    <EditorDocumentProvider document={document} dispatch={dispatch}>
      <Editor document={document} dispatch={dispatch} />
    </EditorDocumentProvider>
  );
}
```

- `useDocumentById` suspends until the document loads. Put a `<Suspense>` boundary around `HostedEditor`, or give the route a `pendingComponent`.
- Without the provider, those hooks return Connect's selected document, which is the wrong one on your page.
- An editor inside another editor gets its own `EditorDocumentProvider`. The hooks read the nearest one.

## Render a drive app

A drive app goes inside `DriveProvider` from `@powerhousedao/reactor-browser`. Its value is `{ drive, dispatch, folder?, nodeId?, open?, preload? }`.

- Without `open`, opening a node navigates Connect's router in that drive.
- With `open`, your code decides what opening a node does, for example keeping the open node in local state. `preload` warms a node the same way.

What an editor receives and how it reads its document is in [Read and change the document](../04-editors/02-read-and-change-the-document.md). What a drive app receives is in [Build the drive app](../05-drive-apps/02-build-the-drive-app.md).
