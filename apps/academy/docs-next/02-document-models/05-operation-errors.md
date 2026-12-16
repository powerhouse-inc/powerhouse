---
title: Operation errors
description: Declare the errors an operation's reducer can throw with `ph.error`, list and throw them, and recognize one with `is` in tests, editors, and resolvers. Read it when an operation must reject an action that breaks a business rule.
---

# Operation errors

Declare each error once with `ph.error` in the version's `errors.ts`, list it in the operations that throw it, and throw it from the reducer. A thrown error rejects the action. The document's history keeps the operation with the error message.

## Declare the errors

```typescript
// document-models/invoice/v1/errors.ts
import { ph } from "document-model";

export const DuplicateLineItem = ph.error("DuplicateLineItem", {
  description: "A line item with the given id already exists.",
});

export const LineItemNotFound = ph.error("LineItemNotFound", {
  description: "No line item has the given id.",
});
```

- The name says what went wrong, in PascalCase, with an acronym as one word: `InvalidDid`, not `InvalidDID`. Give the constant the same name.
- The error's code derives from the name: `LineItemNotFound` has the code `LINE_ITEM_NOT_FOUND`. `LineItemNotFound.errorCode` holds it.
- `description` says when the error happens. It is optional. `reactor-mcp` shows it to coding agents with the operation's schema.

Prefer a specific error to a generic one, such as `InvalidInput`. The caller reads the name and the code to decide what to do next.

## List and throw an error

List the errors of an operation in `errors`. The `errors` member of the reducer's third argument then holds each listed class under its name:

```typescript
// document-models/invoice/v1/modules/line-items.ts
import { ph } from "document-model";
import { invoiceModel } from "../definition.js";
import { LineItemNotFound } from "../errors.js";

export const invoiceLineItems = invoiceModel.module("line-items", {
  operations: ({ global }) => ({
    removeLineItem: global({
      input: ph.input({ fields: { id: ph.OID({ required: true }) } }),
      errors: [LineItemNotFound],
      reduce(state, input, { errors }) {
        const index = state.lineItems.findIndex((item) => item.id === input.id);
        if (index === -1) {
          throw new errors.LineItemNotFound(`No line item has id ${input.id}.`);
        }
        state.lineItems.splice(index, 1);
      },
    }),
  }),
});
```

Several operations can list the same error. To share the check too, throw the imported class from a helper. It is the same class as `errors.LineItemNotFound`:

```typescript
// document-models/invoice/v1/modules/line-items.ts
function findLineItem<T extends { id: string }>(lineItems: T[], id: string): T {
  const lineItem = lineItems.find((item) => item.id === id);
  if (lineItem === undefined) {
    throw new LineItemNotFound(`No line item has id ${id}.`);
  }
  return lineItem;
}
```

- List every error that the reducer or its helpers throw. Nothing checks the list against the code, and callers read the list to learn what can go wrong.
- The message is optional. Without one, the message is the error's name.
- To keep the error you caught, pass it as `cause`: `new LineItemNotFound(message, { cause })`. The operation doesn't record the cause.
- Throw a declared error, not `new Error(...)`, which has no code.

Throw before you change anything:

- Check every rule before you change the state. On a base-reducer 3 document, the default for documents a reactor creates, a rejected action changes nothing. On a base-reducer 2 document, and in a test that calls `reducer` on `utils.createDocument()`, the changes made before the throw stay. [Undo and redo](../03-documents-and-drives/06-undo-and-redo.md) explains the versions.
- Throw before you call `dispatch`, the reducer's signal callback. A signal you sent isn't taken back.

Don't check types in the reducer. The action creator checks the input against the declared input before any reducer runs, and the reducer checks it again. Check business rules only: a missing entity, a duplicate id, a forbidden status change.

## Recognize an error

Each declared class has `is`, which tells whether a value reports that error:

```typescript
// document-models/invoice/v1/tests/line-items.test.ts, inside a test
const document = reducer(
  utils.createDocument(),
  actions.removeLineItem({ id: "li-9" }),
);
const operation = document.operations.global.at(-1);
expect(LineItemNotFound.is(operation)).toBe(true);
```

Use `is`, not `instanceof`. A rejection reaches its caller as data, so it isn't an instance of the class. `is` reads the code and the name from these values:

| Value | Code | Name |
| --- | --- | --- |
| A thrown error | `errorCode` | `name` |
| An operation of a document, and the rejected action an editor gets from `dispatch` | `errorCode` | `errorName` |
| The outcome of an action in a job result, with `kind: "reducer-error"` | `code` | `name` |
| A GraphQL error | `extensions.code` | `extensions.errorName` |

- The code must match. When the value has a name, the name must match too. A GraphQL error without `extensions.errorName` never matches.
- `is` doesn't know the document type. Another model's error with the same name and code matches. Check which document the rejection came from before you call it.

:::warning

On a base-reducer 3 document, the default for documents a reactor creates, a rejection carries only its message. It has no name and no code, so `is` returns `false` for it. `is` works for rejections of base-reducer 2 documents, such as one from `utils.createDocument()`, and for thrown errors.

:::

## What callers see

The operation stays in the document's history with these fields:

| Field | Value | Where it exists |
| --- | --- | --- |
| `error` | The error message, such as `No line item has id li-9.` | Everywhere. |
| `errorName` | The error's name, such as `LineItemNotFound`. | On a base-reducer 2 document that `reducer` returned, and in a `.phd` file exported from it. |
| `errorCode` | The error's code, such as `LINE_ITEM_NOT_FOUND`. | The same as `errorName`. |

The reactor stores only `error`, so a document read through a reactor client, GraphQL or sync has only `error`. The result of the job that ran the action still carries the name and code of a base-reducer 2 rejection.

- **Tests.** `reducer` does not throw. Read the recorded operation. See [Test a document model](06-test-a-document-model.md).
- **Editors.** An editor learns of a rejected action through the callback it passes to `dispatch`. See [Show rejected actions](../04-editors/03-show-rejected-actions.md).
- **Resolvers.** The write receipt's `job.result.actions` holds the outcome of each action. See [Read and write documents in a resolver](../06-subgraphs/03-read-and-write-documents.md).
- **`reactor-mcp`.** `addActions` returns a result for each action, with the error of an action its reducer rejected. The other actions of the batch still apply. When an input fails validation, `addActions` refuses the whole batch and applies nothing. See [Work with documents](../01-get-started/05-work-with-documents.md).

## Choose another code

Pass `code` when callers already rely on a code that the name doesn't give:

```typescript
// document-models/invoice/v1/errors.ts
export const LineItemExists = ph.error("LineItemExists", {
  code: "DUPLICATE_LINE_ITEM",
  description: "A line item with the given id already exists.",
});
```

A code is in SCREAMING_SNAKE_CASE: uppercase letters, digits, and single underscores, starting with a letter. `tsc` refuses another literal, and the file fails to load with `PH-DEF-ERROR-CODE-INVALID`.

## Word an error for one operation

When one operation needs its own description of a shared error, list `describe(...)` instead of the class:

```typescript
// document-models/invoice/v1/modules/line-items.ts, inside operations
setLineItemQuantity: global({
  input: SetLineItemQuantityInput,
  errors: [LineItemNotFound.describe("No line item to change has the id.")],
  reduce(state, input) {
    findLineItem(state.lineItems, input.id).quantity = input.quantity;
  },
}),
```

`describe` changes the description only. The thrown error keeps its name and code. When the condition itself differs, declare another error. Put the details of one rejection, such as the id, in the message you throw.

## Rules checked when the model loads

| Rule | Code |
| --- | --- |
| A name is in PascalCase, holds only letters and digits, and writes an acronym as one word. | `PH-DEF-NAME-INVALID` |
| A name is not `Error`, `Object`, or a built-in error, such as `TypeError` or `RangeError`. | `PH-DEF-NAME-INVALID` |
| A code is in SCREAMING_SNAKE_CASE. | `PH-DEF-ERROR-CODE-INVALID` |
| A model version has one `ph.error` declaration per name. | `PH-DM-DUPLICATE-NAME` |
| An operation lists each error once. | `PH-DM-DUPLICATE-NAME` |
| The errors of one operation have different codes. | `PH-DM-DUPLICATE-ERROR-CODE` |
| `errors` is a list of classes made by `ph.error` and of their `describe(...)` results. A subclass is refused. | `PH-DM-DECLARATION-INVALID` |

`Error name LineItemNotFound is declared by two ph.error calls in this model version` means that two operations list different classes with one name. Declare the error once and import it in both modules, or rename one of the two. If both come from one package, the project has two copies of that package installed. Keep one copy.

Each version has its own errors. Version 2 can declare a name that version 1 has, with another code, or import the declaration of version 1. In an upgrade transition, throw `new Error(...)` instead. The reactor handles a failed upgrade by the error's name, so a declared error named like one of the reactor's own, such as `DocumentNotFoundError`, would be handled as that error.

## Type a model's error codes

`ErrorCodeOf` gives the codes of a class, of a list of classes, or of everything `errors.ts` exports:

```typescript
// document-models/invoice/v1/error-codes.ts
import type { ErrorCodeOf } from "document-model";

export type InvoiceErrorCode = ErrorCodeOf<typeof import("./errors.js")>;
// "DUPLICATE_LINE_ITEM" | "LINE_ITEM_NOT_FOUND"
```

Pass the options of `ph.error` as an object literal. From a variable whose type has no `code`, TypeScript derives the code from the name even when the object holds another one.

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
