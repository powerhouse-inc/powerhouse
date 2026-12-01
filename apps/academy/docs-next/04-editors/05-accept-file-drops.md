---
title: Accept file drops
description: Accept files dropped on an editor, such as images, PDFs or CSV files, with `useEditorFileDrop`. Read it when an editor takes attachments or imports files.
---

# Accept file drops

Connect wraps the drive app, and the editor inside it, in a drop zone. That drop zone imports Powerhouse document files only: `.phd`, `.phdm` and `.zip`. To accept other files in an editor, use `useEditorFileDrop` from `@powerhousedao/reactor-browser`. Most editors don't need it.

## Add a drop target

```tsx
// editors/todo-editor/editor.tsx
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import { useEditorFileDrop } from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { Todo } from "document-models/todo";
import { useState } from "react";

export default function Editor({
  document,
}: EditorProps<DocumentOf<typeof Todo>, ActionOf<typeof Todo>>) {
  const [files, setFiles] = useState<File[]>([]);
  const { dragProps, isDragOver } = useEditorFileDrop({
    accept: [".png", ".jpg", ".jpeg", ".pdf"],
    onFiles: setFiles,
  });

  return (
    <div {...dragProps} className="relative">
      <DocumentToolbar document={document} />
      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-black/40">
          <p className="text-base font-medium text-foreground">
            Drop files to attach
          </p>
        </div>
      )}
      <ul>
        {files.map((file) => (
          <li key={file.name}>{file.name}</li>
        ))}
      </ul>
    </div>
  );
}
```

- Spread `dragProps` on the element that takes the drops. It holds the drag handlers and the `data-accepts-files` attribute. Connect's drop zone ignores drops inside an element with that attribute.
- `accept` lists file extensions with the dot. The match ignores case. Without `accept`, the hook accepts every file.
- `onFiles` gets the dropped files that match `accept`. When none match, it doesn't run.
- `isDragOver` is `true` while files are dragged over the element.
- Give an overlay `pointer-events-none`, as in the example, so it doesn't take the pointer events of the editor under it.

## Handle the files in a child component

The function that handles the files can live in a child component's React context, such as an upload hook of a chat input. To reach it, render a small component inside that context that stores the function in a ref. In `onFiles`, call `ref.current?.(files)`.

## Store the dropped files

`onFiles` gets browser `File` objects. An action's input travels with its operation through sync, so keep a file's bytes out of it. To keep a file with the document, upload it as an attachment and store its reference in the state. See [Upload and show attachments](../09-attachments/03-upload-and-show-attachments.md).

## Turn off Connect's drop zone

A drive app's `isDragAndDropEnabled: false` turns off Connect's drop zone for the drive. It doesn't turn off `useEditorFileDrop`. See [Build the drive app](../05-drive-apps/02-build-the-drive-app.md).
