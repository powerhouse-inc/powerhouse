---
title: Filter operations
description: Choose which operations a processor receives with the factory's `filter`, by document type, scope, branch and document id, and erase a document's data when it is deleted. Read it when a processor receives too much, too little, or keeps data of deleted documents.
---

# Filter operations

The factory returns each processor with a `filter`. The host delivers an operation to the processor when the operation matches every field the filter sets.

## Filter fields

`ProcessorFilter` has four optional fields. Each one is an array of strings.

| Field | Matches the operation's |
| --- | --- |
| `documentType` | Document type, such as `acme/todo-list`. |
| `scope` | Scope, such as `global`, `local` or `document`. |
| `branch` | Branch, such as `main`. |
| `documentId` | Document id. `"*"` matches every id. |

- A field that is missing or empty matches every value.
- Only `documentId` reads `"*"` as every value. In another field, `"*"` is a literal value, so it matches nothing.

`ph generate processor` writes the filter in `processors/<name>/factory.ts`:

| Field | Relational scaffold | Analytics scaffold |
| --- | --- | --- |
| `branch` | `["main"]` | `["main"]` |
| `documentId` | `["*"]` | `["*"]` |
| `documentType` | The `--document-types`. Missing without them. | The same. |
| `scope` | `["global", "document"]` | Not set: every scope. |

## Change the document types

Edit the `documentType` array in `factory.ts`:

```ts
// processors/todo-index/factory.ts
const filter: ProcessorFilter = {
  branch: ["main"],
  documentId: ["*"],
  documentType: ["acme/todo-list", "acme/shopping-list"],
  scope: ["global", "document"],
};
```

Keep `documentType` an array of string literals. `ph generate processor --dir` and `ph migrate` read it back from this file.

A processor without `documentType` receives the operations of every document type, drives included.

## Choose the scopes

- `global` carries the operations of a model's shared state.
- `document` carries `CREATE_DOCUMENT`, `DELETE_DOCUMENT` and `PURGE_DOCUMENT`. Keep it when the processor erases the data of deleted documents.

A processor that sets no `scope` receives every scope. Check `context.scope` before you parse `context.resultingState`.

## Handle deleted documents

A deleted document's data stays in the processor's tables or series until the processor erases it. Two actions mean a document is gone: `DELETE_DOCUMENT`, and `PURGE_DOCUMENT` for a purged document. A purged document's other operations don't arrive. Only its `PURGE_DOCUMENT` does.

A drive's processors also receive the drive's own `DELETE_DOCUMENT` or `PURGE_DOCUMENT`, whatever their filter. It is their last delivery, and `onDisconnect` runs after it.

Handle both actions first in `onOperations`, before any code that parses `resultingState`. The scaffolds do this. Keep their branch:

- Relational: when the deleted document is the drive whose namespace this is, `this.dropNamespace()`. Otherwise, `this.deleteDocumentRows(documentId)`, which deletes the document's rows from every table with a `document_id` or `documentId` column.
- Analytics: ``analyticsStore.clearSeriesBySource(AnalyticsPath.fromString(`ph/doc/${documentId}`), true)``, which clears the values recorded under that source. A processor that records each drive's values apart clears its own drive's source instead. See [Build an analytics processor](04-analytics-processors.md#record-each-value-once).

The id of the deleted document is `input.documentId` when the action has one, and `context.documentId` otherwise. `deletedDocumentId(op)` from `@powerhousedao/shared/processors` returns it for a deletion and `undefined` for any other operation:

```ts
// processors/todo-index/processor.ts, at the start of the loop of onOperations
const deleted = deletedDocumentId({ operation, context });
if (deleted !== undefined) {
  if (this.isNamespaceDrive(deleted)) {
    await this.dropNamespace();
    return;
  }
  await this.deleteDocumentRows(deleted);
  continue;
}
```

Don't erase data in `onDisconnect`. It also runs when the host stops the processor for other reasons, such as when its factory is unregistered.
