---
title: Add an index to a document model
description: Index a field, a computed enum, or items in a list with defineDocumentModel. Preview the entries and check the version before you install it.
---

# Add an index to a document model

Add `indexes` to the version that owns the data. The reactor builds a read model for each index, fills it from existing documents, and updates it after writes. You need no processor.

## Choose the key

Write down one lookup. Put the fields you match for equality first. Put the field you want to sort or range over next.

For example, to list invoices by status, use `byStatus: index(doc.state.global.status)`. The key is a tuple with one value, such as `["SENT"]`. Two invoices with that key produce two results.

## Declare the indexes

Open `document-models/invoice/v1/index.ts`. Keep the modules of the version. The example uses the [invoice state](03-define-the-state.md) and the [line items module](04-add-operations.md).

```ts
// document-models/invoice/v1/index.ts
import { ph } from "document-model";
import { invoiceModel } from "./definition.js";
import { invoiceLineItems } from "./modules/line-items.js";

const Balance = ph.enum("Balance", { values: ["OPEN", "CLOSED"] });
const Priority = ph.enum("Priority", { values: ["HIGHER", "LOW"] });

export const invoiceV1 = invoiceModel.version({
  modules: [invoiceLineItems],
  indexes: ({ doc, index, eb }) => {
    const state = doc.state.global;
    return {
      byStatus: index(state.status),
      byBalance: index({
        key: [Balance],
        expression: eb.case()
          .when(state.status, "=", "PAID")
          .then("CLOSED" as const)
          .else("OPEN" as const)
          .end(),
      }),
      byPriority: index.compute({
        key: [Priority],
        inputs: { lines: state.lineItems },
        revision: 1,
        select: ({ lines }) => {
          const units = lines.reduce((sum, line) => sum + line.quantity, 0);
          return [units > 80 ? "HIGHER" : "LOW"];
        },
      }),
      byQuantity: index.each(state.lineItems, (line) => ({
        id: line.id,
        key: [state.status, line.quantity],
        include: { description: line.description },
      })),
    };
  },
});
```

- `doc` describes paths in the document. Use `doc.state.global` for shared fields and `doc.state.document.version` for the version.
- `eb` builds a typed expression. A JavaScript `if` would test the reference while the package loads. Use `eb.case()` to test a value for each invoice.
- `key: [Balance]` restricts the computed key to the enum. A paid invoice produces `["CLOSED"]`.
- `index.each` produces a result per line. Keep `line.id` stable and unique within the invoice. Two lines with the same quantity keep their own IDs.
- `include` adds fields to `hit.value`. The fields in `include` don't change the sort order.

Keep the existing export of `InvoiceV1` in `document-models/invoice/index.ts`. Callers use `InvoiceV1.indexes.byStatus`. An index on version 1 covers version 1. [Combine sources](11-combine-indexes.md) to cover other versions or models.

## Calculate a key from several items

Use `index.compute` when the calculation needs TypeScript. The `byPriority` selector adds the quantities across all lines of one invoice. An invoice with 80 units gets the key `["LOW"]`. One with 81 gets `["HIGHER"]`. To find the second group, pass `{ eq: ["HIGHER"] }` to `queryIndex` with `InvoiceV1.indexes.byPriority`.

`inputs` selects the values the function receives. If you need the header and the whole global state, replace `inputs` with `reads: ["header", "state.global"]`. Use `select: (doc) => ...` and access `doc.header.name` and `doc.state.global.lineItems`. The host checks access to every field you request, even if a branch skips it.

The build compiles the selector and its helpers. Keep the calculation deterministic. The reactor runs it in an isolated worker. Run `ph generate document-model --all` when you add the first selector or remove the last one. When you change the calculation, increase `revision`. For `PH-DM-INDEX-REVISION`, restore the approved selector or use a revision higher than any you have released for that index.

## Move an index to a helper

Use `ModelIndexContextOf<typeof invoiceModel>` to get the fields and scopes of the invoice version. Import the model as a type.

```ts
// document-models/invoice/v1/by-status.ts
import type { ModelIndexContextOf } from "document-model";
import type { invoiceModel } from "./definition.js";

type Context = ModelIndexContextOf<typeof invoiceModel>;

export function byStatus({ doc, index }: Context) {
  return index(doc.state.global.status);
}
```

In `v1/index.ts`, import `byStatus` from `"./by-status.js"`. Change the callback to `indexes: (context) => {` and add `const { doc, index, eb } = context;` inside it. Replace the first entry with `byStatus: byStatus(context)`. The lookup stays at `InvoiceV1.indexes.byStatus`.

Keep index names fixed. If `PH-DM-INDEX-REFERENCE` points to a change in a name, remove the assignment at the reported location.

## Preview one invoice

Run this example from the package root in a test. The preview evaluates an input you supply. It doesn't write to the reactor or check a caller's permissions.

```ts
// preview-invoice.ts
import { previewIndex } from "document-model/tooling";
import { InvoiceV1 } from "./document-models/invoice/index.js";

const invoice = {
  header: { id: "sample", branch: "main" },
  state: {
    document: { version: 1 },
    global: { status: "DRAFT", recipient: null, dueDate: null, lineItems: [] },
  },
} as const;
const result = await previewIndex(InvoiceV1.indexes.byBalance, invoice);
if (result.status !== "ok") throw new Error(JSON.stringify(result.diagnostics));
console.log(result.entries.map((entry) => entry.key));
```

The initial status is `DRAFT`. Expect one key, `["OPEN"]`.

## Check the package

1. Run `ph model check --json`. Fix the diagnostics at their declaration paths.
2. Run `ph model inspect acme/invoice@1 --json`. Find `byBalance` under the version's `indexes`. Check the key type and the scope.
3. [Build the package](../01-get-started/08-build-and-publish.md#release-a-package-with-indexes) and install it on the target reactor. [Read an index](../03-documents-and-drives/09-read-an-index.md) with a caller who can read the invoices.

For a remote caller, ask the host operator to [admit the route](../06-subgraphs/07-publish-an-index.md#configure-the-host). Adding an index to a version doesn't publish a GraphQL field.
