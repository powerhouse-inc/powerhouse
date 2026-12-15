---
title: Test a document model
description: Test a document model's reducers and rejected operations with Vitest, and keep reducer coverage at 95% with `npm run test:coverage`. Read it after you add or change an operation.
---

# Test a document model

A version's tests live in `document-models/<name>/v<n>/tests/`. They import the version from the model's `index.ts` and run actions through its `reducer`.

## Start from the scaffolded tests

`ph generate document-model --name` writes two test files:

- `v1/tests/document-model.test.ts` checks that a new document has the type id and the initial state.
- `v1/tests/items.test.ts` runs the example operations and checks their errors.

Replace them with tests of the model's own operations.

## Test an operation

Take `actions`, `reducer` and `utils` from the version, as the scaffold does:

```typescript
// document-models/invoice/v1/tests/line-items.test.ts
import { describe, expect, it } from "vitest";
import { InvoiceV1 } from "../../index.js";

const { actions, reducer, utils } = InvoiceV1;

describe("Invoice v1 line items", () => {
  it("adds a line item", () => {
    const document = reducer(
      utils.createDocument(),
      actions.addLineItem({ id: "li-1", description: "Design", quantity: 2 }),
    );
    expect(document.state.global.lineItems).toStrictEqual([
      { id: "li-1", description: "Design", quantity: 2 },
    ]);
  });
});
```

- `utils.createDocument()` returns a new document with the initial state.
- `reducer(document, action)` returns the next document. Chain calls to apply several actions.
- An operation that needs existing state gets it from earlier actions in the same test. Dispatch those first.
- Local operations change `document.state.local` and are recorded in `document.operations.local`.

## Test a rejected operation

`reducer` doesn't throw when an operation's `reduce` throws. It records the operation with the error. Read the last operation it recorded, and check which error rejected it with the error's `is`:

```typescript
// document-models/invoice/v1/tests/line-items.test.ts, inside describe
// import { LineItemNotFound } from "../errors.js";
it("rejects a missing line item", () => {
  const document = reducer(
    utils.createDocument(),
    actions.removeLineItem({ id: "li-9" }),
  );
  const operation = document.operations.global.at(-1);
  expect(operation?.error).toBe("No line item has id li-9.");
  expect(LineItemNotFound.is(operation)).toBe(true);
  expect(document.state.global.lineItems).toStrictEqual([]);
});
```

`is` compares the recorded name and code, which a document from `utils.createDocument()` keeps. A document that a reactor created records only the message by default, so `is` returns `false` for it. See [Recognize an error](05-operation-errors.md#recognize-an-error).

Don't use `expect(() => reducer(...)).toThrow()` for a declared error. It never throws.

An input that breaks the declared input is the exception. The action creator throws before any reducer runs:

```typescript
expect(() =>
  actions.addLineItem({
    id: "li-1",
    description: 1 as unknown as string,
    quantity: 1,
  }),
).toThrow();
```

## Generate input values

`generateMock(schema, overrides?)` from `document-model/mock` returns a random value that passes a Zod schema. Every `ph.input(...)` holds its Zod schema in `.validator`. To reach it from a test, declare the input as an exported constant in the module file, and pass the constant as the operation's `input`:

```typescript
// document-models/invoice/v1/modules/line-items.ts
export const AddLineItemInput = ph.input({
  fields: {
    id: ph.OID({ required: true }),
    description: ph.String({ required: true }),
    quantity: ph.Int({ required: true }),
  },
});

// in the module's operations
addLineItem: global({
  input: AddLineItemInput,
  // errors and reduce as before
}),
```

The schema is typed as any Zod schema, so cast the result with `InputOf`:

```typescript
// document-models/invoice/v1/tests/line-items.test.ts
import type { InputOf } from "document-model";
import { generateMock } from "document-model/mock";
import { describe, expect, it } from "vitest";
import { InvoiceV1 } from "../../index.js";
import { AddLineItemInput } from "../modules/line-items.js";

const { actions, reducer, utils } = InvoiceV1;

describe("Invoice v1 line items", () => {
  it("adds any valid line item", () => {
    const input = generateMock(AddLineItemInput.validator, {
      id: "li-1",
    }) as InputOf<typeof AddLineItemInput>;
    const document = reducer(utils.createDocument(), actions.addLineItem(input));
    expect(document.operations.global.at(-1)?.error).toBeUndefined();
  });
});
```

`generateMock` doesn't generate the fields in `overrides`. Override a field when the reducer needs a fixed value, such as an id that an earlier action created, and a field that `generateMock` throws on because it can't build a valid value.

Import `generateMock` from `document-model/mock`. The `generateMock` that `document-model` exports only throws, and `ph migrate` rewrites old imports of it.

The `document-model/test` entry point holds fixtures for the tests of the `document-model` package itself. A project's tests don't need it.

## Run the tests and coverage

```bash
npm run test
npm run test:coverage
```

`npm run test:coverage` measures the modules in `document-models/**/v*/modules/**`. It fails when lines, branches, functions or statements are under 95%. Below that, add tests in `v<n>/tests/` until it passes. Don't lower the thresholds in `vitest.config.ts` and don't exclude files.

## Reach the branches

Cover the main path of each operation and every error it lists. Each error is a branch.

Write a few scenario tests first, each running many operations the way a user would. Then sort each uncovered branch before you write a test for it:

1. **The value is always set.** Declare the field `{ required: true }` in the state or the input, and the fallback branch goes away.
2. **A rule is missing.** The reducer accepts a value it should refuse. Declare an error and throw it, then test it.
3. **The operator is wrong.** `||` where `??` belongs turns `0`, `false` and `""` into the fallback. Fix the operator and test with a falsy value.
4. **Both sides are valid.** Vary the inputs of a scenario test to reach both.

When no valid input reaches a branch, fix the type, the rule, or the operator that created it. Don't write a test around it.
