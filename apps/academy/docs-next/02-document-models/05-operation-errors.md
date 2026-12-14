---
title: Operation errors
description: Declare the errors an operation's reducer can throw, throw them, and know what tests, editors and `reactor-mcp` see when an operation fails. Read it when an operation must reject an action that breaks a business rule.
---

# Operation errors

An operation declares its errors in `errors`, and its reducer throws them from the `errors` argument. A thrown error rejects the action. The document's history keeps the operation with the error message.

## Declare the errors

```typescript
// document-models/invoice/v1/modules/line-items.ts, inside operations
removeLineItem: global({
  input: ph.input({ fields: { id: ph.OID({ required: true }) } }),
  errors: {
    LineItemNotFound: {
      code: "LINE_ITEM_NOT_FOUND",
      description: "No line item has the given id.",
    },
  },
  reduce(state, input, { errors }) {
    const index = state.lineItems.findIndex((item) => item.id === input.id);
    if (index === -1) {
      throw new errors.LineItemNotFound(`No line item has id ${input.id}.`);
    }
    state.lineItems.splice(index, 1);
  },
}),
```

- The key, such as `LineItemNotFound`, is the error's class name. Write it in PascalCase and say what went wrong. A key that PascalCase would change fails when the file loads.
- `code` is the thrown error's `errorCode`, in upper snake case. Without a `code`, the code is the key.
- `description` says when the error happens. It is optional.
- Two operations of one module can declare the same key only with the same code.

Prefer a specific error to a generic one. Common errors:

- `EntityNotFound`: a referenced entity does not exist.
- `DuplicateId`: the id of a new entry already exists.
- `InvalidInput`: the input breaks a business rule.

## Throw an error

The `errors` member of the reducer's third argument holds a class for each declared error:

```typescript
throw new errors.LineItemNotFound(`No line item has id ${input.id}.`);
```

- The message is optional. Without one, the message is the class name.
- Throw a declared error, not `new Error(...)`. A declared error carries its code to callers.
- Check every rule and throw before you change the state. When a reducer throws, the operation records the error. On a base-reducer 3 document, the default for new documents, none of the reducer's changes apply. On a base-reducer 2 document, and in a test that calls `reducer` on `utils.createDocument()`, the changes it made before the throw stay. [Undo and redo](../03-documents-and-drives/06-undo-and-redo.md) explains the versions.

Don't check types in the reducer. The action creator checks the input against the declared input before any reducer runs, and the reducer checks it again. Check business rules only: a missing entity, a duplicate id, a forbidden status change.

## What callers see

The operation stays in the document's history with these fields:

| Field | Value |
| --- | --- |
| `error` | The error message, such as `No line item has id li-9.` |
| `errorName` | The class name, such as `LineItemNotFound`. The reactor doesn't store it. |
| `errorCode` | The code, such as `LINE_ITEM_NOT_FOUND`. The reactor doesn't store it. |

On a base-reducer 2 document, such as one from `utils.createDocument()`, `errorName` and `errorCode` exist on the document that `reducer` returns, and a `.phd` file exported from that document keeps them. A base-reducer 3 document, the default for documents a reactor creates, records only `error`, even in the document that `reducer` returns. The reactor stores only `error`, so a document read through a reactor client, GraphQL or sync has only `error`.

- **Tests.** `reducer` does not throw. Read the recorded operation: `document.operations.global.at(-1)?.error`. See [Test a document model](06-test-a-document-model.md).
- **Editors.** An editor learns of a rejected action through the callback it passes to `dispatch`. See [Show rejected actions](../04-editors/03-show-rejected-actions.md).
- **`reactor-mcp`.** `addActions` returns a result for each action, with the error of an action its reducer rejected. The other actions of the batch still apply. When an input fails validation, `addActions` refuses the whole batch and applies nothing. See [Work with documents](../01-get-started/05-work-with-documents.md).

## Invalid input

An input that does not match the declared input is a different failure. The action creator throws, and no action exists to dispatch:

```typescript
expect(() =>
  actions.addLineItem({
    id: "li-1",
    description: 1 as unknown as string,
    quantity: 1,
  }),
).toThrow();
```

An action built by hand with an invalid input fails in the reducer instead, and the operation records the validation message in `error`.
