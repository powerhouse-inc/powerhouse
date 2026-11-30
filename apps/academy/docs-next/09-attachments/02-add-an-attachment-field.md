---
title: Add an attachment field
description: Declare a state field and an operation input with `ph.AttachmentRef()`, so a document can hold files such as images or PDFs. Read it when a document model needs to store a file.
---

# Add an attachment field

A file in a document is a `ph.AttachmentRef()` field. It holds the file's reference, `attachment://v<n>:<hash>`, and never the bytes. See [How attachments work](01-how-attachments-work.md).

The examples add files to the `Invoice` model of [Define the state](../02-document-models/03-define-the-state.md).

## Declare the state

Give each file an object of its own, with the reference, the file's name and its media type:

```typescript
// document-models/invoice/v1/definition.ts
export const InvoiceFile = ph.object("InvoiceFile", {
  fields: {
    id: ph.OID({ required: true }),
    file: ph.AttachmentRef({ required: true }),
    fileName: ph.String({ required: true }),
    mimeType: ph.String({ required: true }),
  },
});
```

Add a list of them to the root of the scope, and start it empty:

```typescript
// document-models/invoice/v1/definition.ts, inside the fields of InvoiceState
files: ph.list(ph.ref(InvoiceFile, { required: true }), { required: true }),
```

```typescript
// document-models/invoice/v1/definition.ts, inside initialValue
files: [],
```

- Store the name and the media type in the document. The same bytes have one reference, and two documents can show them under different names. The download calls take the document's name and type as options.
- In TypeScript, the field's type is `` `attachment://v${number}:${string}` ``.

## Declare the operation

Type the input field with `ph.AttachmentRef()` too:

```typescript
// document-models/invoice/v1/modules/files.ts
import { ph } from "document-model";
import { invoiceModel } from "../definition.js";

export const invoiceFiles = invoiceModel.module("files", {
  operations: ({ global }) => ({
    attachFile: global({
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          file: ph.AttachmentRef({ required: true }),
          fileName: ph.String({ required: true }),
          mimeType: ph.String({ required: true }),
        },
      }),
      reduce(state, input) {
        state.files.push({
          id: input.id,
          file: input.file,
          fileName: input.fileName,
          mimeType: input.mimeType,
        });
      },
    }),
  }),
});
```

List the module in `document-models/invoice/v1/index.ts`, as [Add operations](../02-document-models/04-add-operations.md) shows.

:::warning
Switchboard authorizes a download only through an operation whose input carries the reference in an `AttachmentRef` field. A reference passed in a `ph.String()` field, or only written into the state, can be uploaded, but editors and subgraphs can't download it.
:::

- The field can sit in a list or in a named `ph.input` that the operation's input references. Switchboard finds it there too.
- The reducer stores the reference as it is. It doesn't check that the bytes exist: a reducer can't call the network, and the bytes can arrive after the action.

## Remove a file

An operation that removes a file from the state doesn't delete the bytes or the right to read them. The document's history still references them, so its readers can still download them.

## Check the change

Run `ph model check` and `npm run tsc`. [State schema reference](../02-document-models/09-state-schema-reference.md) lists `ph.AttachmentRef()` with the other scalars. To upload a file and dispatch `attachFile`, see [Upload and show attachments](03-upload-and-show-attachments.md).
