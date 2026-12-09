---
title: Define the state
description: Declare a document model's metadata, state types and initial values with `defineDocumentModel` and the `ph` builders, including a local scope. Read it when you add or change the fields of a document model's state.
---

# Define the state

A document model's state lives in `document-models/<name>/v<n>/definition.ts`. You declare it with `defineDocumentModel` and the `ph` builders from `document-model`.

## Declare the model

```typescript
// document-models/invoice/v1/definition.ts
import { defineDocumentModel, ph } from "document-model";

export const InvoiceStatus = ph.enum("InvoiceStatus", {
  values: ["DRAFT", "SENT", "PAID"],
});

export const LineItem = ph.object("LineItem", {
  fields: {
    id: ph.OID({ required: true }),
    description: ph.String({ required: true }),
    quantity: ph.Int({ required: true }),
  },
});

export const invoiceModel = defineDocumentModel({
  id: "acme/invoice",
  name: "Invoice",
  description: "An invoice and its line items.",
  extension: ".inv",
  version: 1,
  author: { name: "Acme", website: "https://acme.example" },
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          status: ph.ref(InvoiceStatus, { required: true }),
          recipient: ph.String(),
          dueDate: ph.DateTime(),
          lineItems: ph.list(ph.ref(LineItem, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: {
        status: "DRAFT",
        recipient: null,
        dueDate: null,
        lineItems: [],
      },
    },
  },
});
```

`defineDocumentModel` takes these fields:

| Field | Value |
| --- | --- |
| `id` | The type id, such as `acme/invoice`. |
| `name` | The display name. The state type names derive from it. |
| `description` | A sentence about the model. It can be empty. |
| `extension` | The file extension of exported documents. |
| `version` | The version this file declares: `1`, then the next integer for each new version. |
| `author` | `{ name, website }`. `website` is optional and can be `null`. |
| `changeLog` | Optional. A list of strings. |
| `scopes` | `global`, an optional `local`, and optional `auxiliaryTypes`. |

## Declare types and fields

- A field is a call: `ph.String()`, `ph.OID({ required: true })`. [State schema reference](09-state-schema-reference.md) lists every scalar.
- `ph.object`, `ph.enum` and `ph.union` declare named types. A field uses one through `ph.ref(Type)`.
- `ph.list(item)` is an array of `item`.
- A field is optional unless its options say `{ required: true }`. A list and its item each take their own `required`.
- Export the named types from `definition.ts`, so modules and tests can use them.

## Name the state roots

The root of each scope is a `ph.object` named after the model's name in PascalCase:

- `scopes.global.schema`: `<Name>State`, such as `InvoiceState` or, for `Book List`, `BookListState`.
- `scopes.local.schema`: `<Name>LocalState`.

Any other name fails with `PH-DM-STATE-ROOT-INVALID` when the file loads.

## Set the initial value

`initialValue` is the state of every new document. `defineDocumentModel` checks that it is plain data, and `version()` checks it against the schema.

- Give every field of the root a value. Use `null` for an optional field without one.
- Use plain JSON data only.
- Make a root field required only when it has a natural starting value, such as an empty list or a first status.
- Put only what an empty document needs in `initialValue`. Operations set the rest.

## Add a local scope

To add a local scope, declare `scopes.local` beside `global`:

```typescript
// document-models/invoice/v1/definition.ts, inside scopes
local: {
  schema: ph.object("InvoiceLocalState", {
    fields: { draftNote: ph.String() },
  }),
  initialValue: { draftNote: null },
},
```

A model without local state leaves `scopes.local` out. Operations on the local scope use the `local` builder. See [Add operations](04-add-operations.md).

## Shape the data

- Make a collection a required list of required items: `ph.list(ph.ref(LineItem, { required: true }), { required: true })`, starting as `[]`.
- Give each object in a list a required `id: ph.OID({ required: true })`. Use `ph.OID` for ids inside the document and `ph.PHID` for references to other documents, not `ph.ID`.
- To show a referenced document's title or another of its fields, store a copy next to the `PHID`. A reducer can't read another document, so the action's input carries the value.
- Use `ph.enum` for a status, with the first status in `initialValue`.
- Use the array order as the list order. To reorder, add an operation such as `moveLineItem` instead of a `position` field.
- Store a tree as a flat list with an optional `parentId: ph.OID()`.

## Check the change

After a state change, check every reducer and editor that reads or writes the changed fields. Then run `ph model check` and `npm run tsc`. A change that documents of this version cannot follow belongs in a new version. See [Add a version](07-add-a-version.md).
