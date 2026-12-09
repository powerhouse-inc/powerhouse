---
title: Import and export documents
description: Download a document as a `.phd` file, download a folder or drive as a zip, import files into a drive with progress, and read or write document files in Node. Read it when users or scripts move documents in and out of a reactor.
---

# Import and export documents

A document file is a zip that holds the document's header, initial state, current state, and operations. Its name ends in `.<extension>.phd`, where `<extension>` is the model's file extension, such as `invoice.phd` for a model with the extension `invoice`. Importing a file replays its operations, so the document arrives with its full history.

The browser functions on this page come from `@powerhousedao/reactor-browser` and run in Connect. The file functions come from `document-model`.

## Download a document from an editor

`useDownloadDocument(documentId)` returns a function that exports the document:

```tsx
const download = useDownloadDocument(document.header.id);
return <button onClick={() => void download()}>Download</button>;
```

The function reads the document with its operations, checks it, and saves it. Connect opens a save dialog where the browser supports one, and starts a download where it doesn't. A document that fails the check opens Connect's modal instead. Errors show as a toast. The download button of `DocumentToolbar` does the same.

`exportFile(document, suggestedName?)` is the same export without the check and the toast. It reads the operations itself, so the document you pass can come from a read.

## Download a folder or drive

`useDownloadFolder(folderNode?)` returns a function that downloads a folder of the selected drive, or the whole drive without a folder, as one zip. The zip has one directory per folder and one `.phd` file per document. A toast reports how many files it holds and how many failed.

Outside a hook, `downloadFolderZip(drive, folderNode?, onProgress?)` does the same for any drive. `onProgress(done, total)` reports each document. It resolves to `{ zip, archiveName, entryCount, failed }`, where `failed` lists the documents it couldn't export.

## Import a file into a drive

`addFileWithProgress(file, driveId, name?, parentFolder?, onProgress?, documentTypes?, resolveConflict?)` loads a `.phd` file and adds the document to a drive:

```ts
const fileNode = await addFileWithProgress(
  file,
  driveId,
  undefined,
  folderId,
  (progress) => setProgress(progress.progress),
);
```

- `name` sets the document's name. Omit it to keep the file's.
- `documentTypes` limits the import to those document types.
- `onProgress` receives a `FileUploadProgress` with `stage` and `progress` from 0 to 100. `stage` moves through `"loading"`, `"initializing"`, `"uploading"` and `"complete"`, or ends at `"failed"`, `"conflict"` or `"unsupported-document-type"`.
- When the folder already holds the document, the import stops at `"conflict"`, with `duplicateType` `"id"` or `"name"`, and returns `undefined`. Pass `"duplicate"` as `resolveConflict` to import a copy with a new id.

It resolves to the new file node. It throws when the user may not create documents. A file whose document model Connect lacks ends at `"unsupported-document-type"`. A file from a version that Connect doesn't support opens Connect's version modal.

To read a file without adding it, call `loadFile(file)`. It replays the file with the model versions Connect holds and returns the document.

## Import a zip of many documents

A bulk archive is a zip whose files are `.phd` files, in folders. `expandBulkArchive(file, driveId, targetParent)` creates the archive's folders in the drive under `targetParent`, a folder node, or at the root when it is `undefined`. It reuses folders with the same name. It returns one job per document file, `{ file, parent }`. Import each job with `addFileWithProgress`:

```ts
const jobs = await expandBulkArchive(file, driveId, undefined);
for (const job of jobs) {
  await addFileWithProgress(job.file, driveId, undefined, job.parent?.id);
}
```

A single `.phd` file comes back as one job. An archive with no document file throws before it creates any folder.

## Read and write document files in Node

`document-model` has the file functions that the browser ones build on:

| Export | Does |
| --- | --- |
| `createZip(document)` | Resolves to the document file as a `Uint8Array`. |
| `isDocumentZip(data)` | Resolves to `true` when `data` is a single document file. Await it: the promise itself is always truthy. |
| `parseBulkArchive(data)` | Resolves to the files in a zip, each `{ path, data }`. Rejects when the zip holds no files. |

`writeFileNode(directory, fileName, data)` from `document-model/node` writes bytes to a file, creates the directory, and resolves to the file's path. A model version's `utils.loadFromInput(input)` reads a document file of that model from a `Uint8Array`, an `ArrayBuffer` or a `Blob`.

```ts
// scripts/export-invoice.ts
import { createZip } from "document-model";
import { writeFileNode } from "document-model/node";
import { Invoice } from "../document-models/invoice/index.js";

const document = Invoice.reducer(
  Invoice.utils.createDocument(),
  Invoice.actions.setName("March"),
);
await writeFileNode("exports", "march.invoice.phd", await createZip(document));
```

`createZip` writes the operations the document holds. A document built with the model's `reducer` holds all of them. A document read from a reactor client can hold none. Export those with `exportFile` in Connect.
