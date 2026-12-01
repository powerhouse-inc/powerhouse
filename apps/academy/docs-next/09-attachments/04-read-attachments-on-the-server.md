---
title: Read attachments in a subgraph or a processor
description: Download an attachment's bytes in a subgraph resolver with `subgraph.attachmentsFor(request)`, or in a processor with `module.attachments`, and handle an attachment whose upload hasn't finished. Read it when server code reads the files of a document.
---

# Read attachments in a subgraph or a processor

A subgraph and a processor each get an attachment client, with the download calls that [Upload and show attachments](03-upload-and-show-attachments.md) lists. `saveAttachment` is the one call that works only in a browser. The examples read the `files` of the invoice from [Add an attachment field](02-add-an-attachment-field.md).

## Read an attachment in a subgraph

`subgraph.attachmentsFor(request)` returns a client that acts as the caller of the request. Calls in the same request share one client.

```ts
// subgraphs/invoice-files/index.ts, an entry of getSchema
schema.query("invoiceFileText", {
  args: {
    documentId: ph.String({ required: true }),
    fileId: ph.OID({ required: true }),
  },
  type: ph.String({ required: true }),
  resolve: async ({ args, request, subgraph }) => {
    const handle = await subgraph.assertCanRead(args.documentId, request);
    const document = await request.clients.read.get(handle.fetchIdentifier);
    if (!Invoice.utils.isDocumentOfType(document)) {
      throw new GraphQLError("The document is not an invoice.");
    }
    const file = document.state.global.files.find((f) => f.id === args.fileId);
    if (!file) {
      throw new GraphQLError(`The invoice has no file ${args.fileId}.`);
    }
    const { blob } = await subgraph
      .attachmentsFor(request)
      .downloadBlob({ documentId: document.header.id, ref: file.file });
    return blob.text();
  },
}),
```

The imports are those of [Read and write documents in a resolver](../06-subgraphs/03-read-and-write-documents.md), with `Invoice` from `../../document-models/invoice/index.js`.

The client checks the read itself, as Connect's download does. The caller must be able to read the named document, and an operation of that document must carry the reference. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md) for the caller's access to the document.

| Error | When |
| --- | --- |
| `name` `"AttachmentNotFound"` | The caller can't read the document, no operation of it carries the reference, the reference is unknown, or `documentId` is missing. All four look the same, so the error doesn't reveal that the file exists. |
| `name` `"AttachmentPending"` | The reference is known and the upload hasn't finished. |
| A `GraphQLError` with `extensions.code` `"UNAUTHENTICATED"` | The caller is anonymous and Switchboard refuses anonymous callers. An upload by an anonymous caller fails the same way when Switchboard has auth turned on. |
| `name` `"AttachmentAccessUnavailable"` | Switchboard doesn't keep the index of references, so it can decide no read. |
| `name` `"AttachmentAccessFailed"` | The access check itself threw. Switchboard logs the cause, and the error keeps it as `cause`. |

- `getShareLink` fails on this client. Use `downloadBlob` or `download`.
- `attachmentsFor` throws `This host provides no attachment client to subgraphs` on a host that gives subgraphs no attachments. Switchboard gives every subgraph one.

## Read an attachment in a processor

The processor's factory receives the host module. Its `attachments` member is the processor's client. Hand it to the processor:

```ts
// processors/invoice-files/factory.ts, after the processor is built
processor.attachments = module.attachments;
```

```ts
// processors/invoice-files/processor.ts, a field of the class
attachments?: IProcessorHostModule["attachments"];
```

```ts
// processors/invoice-files/processor.ts, inside the loop of onOperations
if (operation.action.type === "ATTACH_FILE" && this.attachments) {
  const input = operation.action.input as SourceOf<typeof InvoiceFile>;
  const { blob } = await this.attachments.downloadBlob({
    documentId: context.documentId,
    ref: input.file,
  });
  // Write the rows you derive from blob, keyed by context.documentId.
}
```

The processor imports `IProcessorHostModule` from `@powerhousedao/reactor-browser`, `SourceOf` from `document-model`, and `InvoiceFile` from `../../document-models/invoice/v1/definition.js`, all as types. The input of `attachFile` has the fields of `InvoiceFile`.

What the client may read depends on where the processor runs:

- In Switchboard, the client reads Switchboard's storage directly and checks no caller. A processor acts for no user.
- In Connect, the client downloads from Connect's Switchboard with the signed-in user's token, and Switchboard checks the read as it does for an editor. Without an attachment service, every call fails with `NullAttachmentService: no attachment service configured`.

## Handle an upload that hasn't finished

An editor dispatches the action before it uploads the bytes. A processor can therefore receive the operation while the upload is still running, and a download then fails:

- In Switchboard, with an error whose `name` is `"AttachmentPending"`. Its `expiresAtUtc` is the time the reservation of the upload expires.
- In Connect, with an error whose `name` is `"AttachmentNotFound"`, the same error as for a file the user can't read.

A processor that needs the bytes handles that error. One way is to store the reference and read the bytes later, for example in a subgraph resolver when a client asks for them.

Check errors by `name`, not with `instanceof`. A project doesn't depend on `@powerhousedao/reactor-attachments` itself, and a dev server can load two copies of its error classes.
