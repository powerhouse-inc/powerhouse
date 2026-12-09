---
title: How attachments work
description: Why a document stores an `attachment://` reference instead of a file's bytes, how an upload and a download run, who may read an attachment, and where Switchboard keeps the bytes. Read it before you add files, images, or PDFs to a document model.
---

# How attachments work

An attachment is a file that belongs to a document, such as a scanned receipt or a contract PDF. The document doesn't hold the file. It holds a reference, `attachment://v1:<hash>`, where `<hash>` is the SHA-256 of the file's bytes in 64 lowercase hex digits. Switchboard stores the bytes and serves them to readers of the document.

## Why the bytes stay out of the document

A document is the list of its operations. Every peer that syncs the document receives every operation, replays it, and keeps it for as long as the document exists. Bytes inside an action would travel with each sync and stay in the history even after the user removes the file. A reference is a short string, so the operation stays small, and the bytes move once, over HTTP, to the readers who ask for them.

Because the reference is the hash of the content, the same bytes always give the same reference:

- Two users who attach the same file produce the same reference.
- Switchboard keeps one copy. When an upload names a hash it already holds, Switchboard returns the existing reference and the client sends no bytes.
- A reference can't point at different bytes later. Switchboard refuses an upload whose bytes don't match the hash or the size the client declared.

## How an upload runs

The client computes the reference before it sends any bytes. An editor does it in three steps:

1. Hash the file. `preprocess` reads the whole file and returns the reference, the size, and the upload options.
2. Dispatch an action that carries the reference. The document has the attachment from this moment, and every peer sees it.
3. Upload the bytes. The client reserves an upload for that hash and size, then sends the bytes. Switchboard checks them against the hash.

Between steps 2 and 3, the reference exists and the bytes don't. Switchboard reports the attachment as pending, and a read of it fails until the upload completes:

- Subgraphs and processors in Switchboard get an error named `AttachmentPending`.
- Connect gets an error named `AttachmentNotFound`. Switchboard answers a download request for bytes it doesn't hold yet with "not found".

A reservation expires after 24 hours. Switchboard deletes expired reservations every hour.

[Upload and show attachments](03-upload-and-show-attachments.md) shows these steps in an editor.

## Who can read an attachment

Knowing a reference is not enough to download it. Every read names a document, and Switchboard serves the bytes only when both of these hold:

- The caller can read that document.
- An operation of that document carries the reference in an `AttachmentRef` field of its input.

Switchboard learns the second fact from each operation it applies. It reads only the input fields that the operation's schema types as `AttachmentRef`, so a reference in a `String` field authorizes nothing. An operation that the reducer rejected adds nothing either. A refusal, an unknown reference and a missing document all answer "not found", so a refusal doesn't reveal that the file exists.

Some consequences:

- Bytes that no operation references are served to no one, the uploader included.
- An operation that removes the reference from the state later doesn't remove it from the history. Readers of the document can still download it.
- An attachment that two documents reference is readable through each document, on that document's own terms.
- Switchboard learns of a new reference shortly after the operation is applied. A preview requested in the same moment can fail at first. `useAttachmentPreview` retries for this reason.

[Add an attachment field](02-add-an-attachment-field.md) shows how to declare the field.

## How a download runs

A download takes two requests. The client first asks Switchboard for a download target, sending the document id and its user's token. Switchboard checks the read and answers with a short-lived URL. The client then fetches the bytes from that URL:

- With filesystem storage, the URL points at Switchboard and carries a signature that expires.
- With S3 storage, the URL is a presigned URL of the bucket, and the bytes come from the bucket.

Either URL lasts 300 seconds by default. [Store attachments](05-store-attachments.md) covers the storage, the signing secret, and the lifetime.

## Where each part runs

| Part | Runs in | Does |
| --- | --- | --- |
| `ph.AttachmentRef()` field | The document model | Holds the reference in the state and in operation inputs. |
| `@powerhousedao/reactor-browser` hooks | Editors and drive apps in Connect | Hash, upload, preview and download, through the Switchboard that Connect is connected to. |
| `subgraph.attachmentsFor(request)` | Subgraphs in Switchboard | Reads and uploads as the caller of the request. |
| `module.attachments` | Processors | Reads and uploads from a processor. |
| The `attachments` Switchboard plugin | Switchboard | Serves the `/attachments` HTTP routes that Connect uses. |

Connect stores no attachment bytes. It sends them to a Switchboard and reads them back from it.

## In Vetra

`ph vetra` runs a Switchboard with the `attachments` plugin, and its Connect uploads to that Switchboard. The bytes land in `.ph/attachments/` in the project, on the filesystem storage. Nothing needs configuring to try attachments locally.
