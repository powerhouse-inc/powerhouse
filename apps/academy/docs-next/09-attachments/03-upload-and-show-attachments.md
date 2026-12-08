---
title: Upload and show attachments
description: Upload a file from an editor with `useAttachmentUpload`, show upload progress, preview an attachment with `useAttachmentPreview`, and download one with `useAttachments`. Read it when an editor or a drive app uploads, shows, or downloads files.
---

# Upload and show attachments

The attachment hooks of `@powerhousedao/reactor-browser` hash, upload, preview, and download files in Connect. The examples use the `attachFile` operation and the `files` list from [Add an attachment field](02-add-an-attachment-field.md).

## Check that Connect can store files

Connect sends attachment bytes to a Switchboard. It uses the Switchboard of its first remote backend, or else the origin of the first remote drive in `connect.drives.defaultDrives`. In `ph vetra`, that is the project's own Switchboard.

A Connect without either has no attachment service. `useAttachments()` then returns `undefined`, and `preprocess` throws `AttachmentClient not available`.

## Upload a file

Hash the file, dispatch the action with its reference, then upload the bytes:

```tsx
// editors/invoice-editor/components/AttachFile.tsx
import { useAttachmentUpload } from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { generateId } from "document-model";
import { Invoice } from "document-models/invoice";

type Props = Pick<
  EditorProps<DocumentOf<typeof Invoice>, ActionOf<typeof Invoice>>,
  "document" | "dispatch"
>;

export function AttachFile({ document, dispatch }: Props) {
  const { preprocess, upload, stage, progress, error } = useAttachmentUpload();

  async function attach(file: File) {
    const prepared = await preprocess(file, { documentId: document.header.id });
    dispatch(
      Invoice.actions.attachFile({
        id: generateId(),
        file: prepared.ref,
        fileName: file.name,
        mimeType: prepared.options.mimeType,
      }),
    );
    await upload(prepared);
  }

  return (
    <div>
      <input
        type="file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void attach(file);
        }}
      />
      {stage === "uploading" && <progress max={100} value={progress.percent} />}
      {error && <p>{error.message}</p>}
    </div>
  );
}
```

- `preprocess(file, { documentId })` reads the whole file and returns `ref`, `hash`, `sizeBytes`, `options` and `blob`. `options` holds the `mimeType` and `fileName` the upload declares. `documentId` sends the file to the Switchboard that serves the document, when Connect talks to several.
- Dispatch first, then call `upload(prepared)`. The document has the attachment at once, and its peers see it while the bytes are still on their way.
- When Switchboard already holds the same bytes, `upload` sends nothing and finishes at 100%.
- The upload declares the file's `type` as its media type. A file without one, such as an unknown extension, has `type === ""`, and Switchboard refuses it. Give it a type first: `new File([file], file.name, { type: "application/octet-stream" })`.
- The bytes can't change between `preprocess` and `upload`. Switchboard refuses bytes that don't match the hash.

To take dropped files, call `attach` from the `onFiles` of `useEditorFileDrop`. See [Accept file drops](../04-editors/05-accept-file-drops.md).

## Show the upload's progress

`useAttachmentUpload()` returns the state of the last upload:

| Member | Value |
| --- | --- |
| `stage` | `"idle"`, `"hashing"`, `"reserving"`, `"uploading"`, `"done"` or `"error"`. |
| `progress` | `{ percent, loaded, total, indeterminate }`. `percent` runs from 0 to 100. `loaded` and `total` are bytes, and `total` is `undefined` until the size is known. `indeterminate` is `true` while a stage has moved no bytes yet, such as `reserving`. While `stage` is `hashing`, `progress` stays at 0. |
| `result` | `{ hash, ref, header }` once the upload is done. |
| `error` | The error of a failed step. `progress` keeps the value it had when the step failed. |
| `cancel()` | Stops the upload in flight. The `upload` promise rejects. |
| `reset()` | Stops an upload in flight and returns the hook to `idle`. |

## Show an attachment

`useAttachmentPreview` downloads an attachment and gives an object URL for an `img`, `iframe` or `video`:

```tsx
// editors/invoice-editor/components/FilePreview.tsx
import { useAttachmentPreview } from "@powerhousedao/reactor-browser";

type Props = {
  documentId: string;
  file: `attachment://v${number}:${string}`;
  fileName: string;
};

export function FilePreview({ documentId, file, fileName }: Props) {
  const { url, loading, error } = useAttachmentPreview({ documentId, ref: file });

  if (loading) return <p>Loading {fileName}</p>;
  if (error || !url) return <p>{fileName} is not available.</p>;
  return <img src={url} alt={fileName} />;
}
```

- Pass `ref: null` or `undefined` to load nothing.
- A newly dispatched reference isn't readable at once, so the hook retries a failed download. `retries` defaults to `3` and `retryDelayMs` to `3000`. While it retries, `loading` stays `true`, and `lastError`, `attempt` and `maxAttempts` say why and how often.
- The result also has `header`, with the `fileName`, `mimeType` and `sizeBytes` Switchboard stored, and `stage` and `progress` for the download.
- The hook revokes the object URL when the component unmounts or `documentId` or `ref` changes.

## Download an attachment

`useAttachments()` returns the attachment client, or `undefined` without an attachment service. Its download calls name the document that authorizes the read:

```tsx
// editors/invoice-editor/components/DownloadFile.tsx
import { useAttachments } from "@powerhousedao/reactor-browser";

type Props = {
  documentId: string;
  file: `attachment://v${number}:${string}`;
  fileName: string;
};

export function DownloadFile({ documentId, file, fileName }: Props) {
  const attachments = useAttachments();

  return (
    <button
      type="button"
      disabled={!attachments}
      onClick={() =>
        void attachments?.saveAttachment({ documentId, ref: file }, { fileName })
      }
    >
      Download
    </button>
  );
}
```

| Call | Does |
| --- | --- |
| `saveAttachment(input, { fileName?, mimeType? })` | Downloads the file and hands it to the browser as a file download. |
| `downloadBlob(input, { mimeType? })` | Resolves with `{ blob, header }`. |
| `downloadObjectUrl(input, { mimeType? })` | Resolves with `{ url, header, revoke }`. Call `revoke()` when you no longer show the URL. |
| `download(input)` | Resolves with `{ header, body }`, where `body` is a `ReadableStream`. |
| `getShareLink({ documentId, ref, expiresIn? })` | Resolves with `{ url, expiresAtUtc }`, a URL anyone can open until it expires. It works only with S3 storage. See [Store attachments](05-store-attachments.md). |
| `uploadMany(inputs, options?)`, `downloadMany(inputs, options?)` | Run several uploads or downloads, four at a time by default. |

`input` is `{ documentId, ref }`. Pass the document's own `fileName` and `mimeType`. Switchboard's header holds the name and type of the upload that stored the bytes, which another document may have made.

Code outside React gets the same client from `getAttachmentClient()`.
