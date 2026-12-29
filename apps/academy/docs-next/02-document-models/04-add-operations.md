---
title: Add operations
description: Declare a module and its operations, each with its input, errors and a pure reducer, and list the module in the version. Read it when a document model needs a new action or a change to what an action does.
---

# Add operations

An operation is declared in a module file, `document-models/<name>/v<n>/modules/<module>.ts`. It takes effect once the version's `index.ts` lists the module.

## Declare a module

```typescript
// document-models/invoice/v1/modules/line-items.ts
import { ph } from "document-model";
import { invoiceModel } from "../definition.js";
import { DuplicateLineItem } from "../errors.js";

export const invoiceLineItems = invoiceModel.module("line-items", {
  operations: ({ global }) => ({
    addLineItem: global({
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          description: ph.String({ required: true }),
          quantity: ph.Int({ required: true }),
        },
      }),
      errors: [DuplicateLineItem],
      reduce(state, input, { errors }) {
        if (state.lineItems.some((item) => item.id === input.id)) {
          throw new errors.DuplicateLineItem(`Line item ${input.id} exists.`);
        }
        state.lineItems.push({
          id: input.id,
          description: input.description,
          quantity: input.quantity,
        });
      },
    }),
  }),
});
```

- `invoiceModel.module(key, { operations })` declares the module. The key, such as `"line-items"`, is unique in the version.
- `global({ ... })` declares an operation on the global state. `local({ ... })` declares one on the local state: `operations: ({ global, local }) => ({ ... })`.
- `input` is a `ph.input({ fields })`. Fields follow the rules in [Define the state](03-define-the-state.md). Through `ph.ref`, an input can use a `ph.enum` or a named `ph.input`. It cannot use a `ph.object`, so mirror a state object in a `ph.input` of its own.
- `errors` lists the errors the reducer can throw. Declare each one in the version's `errors.ts` with `ph.error("DuplicateLineItem")`. See [Operation errors](05-operation-errors.md).
- `reduce(state, input, context)` changes the scope's state, `state`, in place. It returns nothing.

## Name the operation

The key is the operation's name in camelCase, and every other name derives from it:

| From `addLineItem` | Name |
| --- | --- |
| Action creator | `actions.addLineItem` |
| Action type | `ADD_LINE_ITEM` |
| GraphQL input type | `AddLineItemInput` |

- A key that camelCase would change, such as `add_line_item` or `AddLineItem`, fails when the file loads.
- No two operations of a version can share a key, even in different modules.
- Give each operation its own input. A named `ph.input` must be named `<Operation>Input`, so one that two operations use as their input fails with `PH-DM-DECLARATION-INVALID`. To share fields, reference the named `ph.input` from a field of each operation's input.
- An action type that belongs to the platform is refused: `SET_NAME`, `SET_PREFERRED_EDITOR`, `SET_SLUG`, `NOOP`, `UNDO`, `REDO`, `RETRACT`, `CREATE_DOCUMENT`, `DELETE_DOCUMENT`, `UPGRADE_DOCUMENT`, `ADD_RELATIONSHIP`, `REMOVE_RELATIONSHIP`, `UPDATE_RELATIONSHIP` and `PURGE_DOCUMENT`.

## List the module in the version

```typescript
// document-models/invoice/v1/index.ts
import { invoiceModel } from "./definition.js";
import { invoiceLineItems } from "./modules/line-items.js";

export const invoiceV1 = invoiceModel.version({
  modules: [invoiceLineItems],
});
```

A module that the version does not list has no effect.

## Keep reducers pure

The same state and action must always give the same result, on every peer that replays the document. In a reducer, don't call:

- `crypto.randomUUID()`, `Math.random()`, `Date.now()` or `new Date()`;
- an API, or any code with side effects;
- an `async` function.

Every dynamic value comes from the input:

- For the id of a new object, add `id: ph.OID({ required: true })` to the input. The caller creates it with `generateId()` from `document-model`.
- For a time, add `timestamp: ph.DateTime({ required: true })` to the input.
- Compute other values before you dispatch the action.

Don't fall back to a generated value either. `input.id || crypto.randomUUID()` is as impure as `crypto.randomUUID()`.

## Handle optional inputs

An optional input field can be `null` or `undefined`. An optional state field holds a value or `null`, so TypeScript refuses `undefined` in the state.

- Store `null` for a missing value: `state.recipient = input.recipient ?? null;`. Do the same with a result that can be `undefined`, such as `find()`, `pop()`, or `Map.get()`: `state.current = state.lineItems.find((item) => item.id === input.id) ?? null;`. A list whose items are optional needs it for each item: `state.tags = input.tags?.map((tag) => tag ?? null) ?? null;`.
- Use `??`, not `||`. `||` replaces valid falsy values such as `0`, `false` and `""`.
- To assign only a value that is present, compare with `!= null`, which excludes both `null` and `undefined`: `if (input.dueDate != null) state.dueDate = input.dueDate;`.

## Declare an operation without input

Leave `input` out. The action creator then takes no argument:

```typescript
// document-models/invoice/v1/modules/line-items.ts, inside operations
clearLineItems: global({
  reduce(state) {
    state.lineItems = [];
  },
}),
```

- `actions.clearLineItems()` creates the action, with `{}` as its input.
- Call the creator in an event handler: `onClick={() => dispatch(actions.clearLineItems())}`. TypeScript refuses `onClick={actions.clearLineItems}`, because the click event would become the input.
- `input: undefined` is refused when the file loads. If you did declare the input, check for a circular import.
- A 6.3 host refuses the package. To run on 6.3 and 6.4 hosts, write `input: ph.input({ fields: {} })`, and give `document-model` a peer range that covers both.

## Shorten an input

When a `ph.input` has only `fields`, you can pass the fields on their own. `global` and `local` build the `ph.input` from them, so the model is the same:

| Shortcut | Same as |
| --- | --- |
| `input: { id: ph.OID({ required: true }) }` | `input: ph.input({ fields: { id: ph.OID({ required: true }) } })` |
| `input: LineItem.fields` | `input: ph.input({ fields: LineItem.fields })` |
| `input: {}` | `input: ph.input({ fields: {} })` |

- `LineItem.fields` holds the fields of a type made with `ph.object`. The input changes whenever the type does, so a required field added to `LineItem` becomes required in the operation too. A type with a field that references another `ph.object` can't be passed whole, because an input can't use a `ph.object`. To take only some of the fields, pick them: `input: { id: LineItem.fields.id, quantity: LineItem.fields.quantity }`.
- Write the `ph.input` when the input has a description, when a field of another input references it by name, or when you use it outside the operation, as in [Generate input values](06-test-a-document-model.md#generate-input-values).

## Check the change

Run `ph model check` and `npm run tsc`, then test the operation and each error it lists. See [Test a document model](06-test-a-document-model.md). Update the editor if it dispatches the operation.
