---
title: Test a processor
description: Test a processor with the helpers of `@powerhousedao/shared/processors/testing`, an in-memory database and operations from your model's reducer, starting from the test codegen writes. Read it when you write or change a processor's tests.
---

# Test a processor

A processor test builds the processor as its factory does, calls `onOperations` with operations, and reads what the processor wrote. `@powerhousedao/shared/processors/testing` has the helpers.

## Import the testing helpers

| Helper | What it does |
| --- | --- |
| `createTestRelationalDb()` | An in-memory PGlite database, as a host's `module.relationalDb`. `db.destroy()` closes it. |
| `runProcessorMigrations(db, namespace, up)` | Opens `namespace` as a factory does, runs `up` in it, and returns the namespaced database. |
| `operationsWithContext(document)` | A document's operations, as `onOperations` receives them. It takes an optional list of scopes. |
| `testOperation(options)` | One operation without a reducer: `documentId`, `documentType` and `type`, plus optional `input`, `scope`, `index` and `timestampUtcMs`. The scope defaults to `global`. |

## Adapt the starter test

A new relational processor comes with `processors/<name>/processor.test.ts`. It builds the processor on `createTestRelationalDb()` and checks the scaffold's `documents` table, with one test for a created document and one for a deleted one. Codegen writes the file only with a new `processor.ts`, and never rewrites it. When you change the tables, change the test with them.

An analytics processor gets no starter test.

## Test with your model's operations

To feed the processor real operations, run actions through your model's reducer and pass the document to `operationsWithContext`:

```ts
// processors/todo-index/processor.test.ts
import type { IRelationalDb } from "@powerhousedao/shared/processors";
import {
  createTestRelationalDb,
  operationsWithContext,
} from "@powerhousedao/shared/processors/testing";
import { afterEach, describe, expect, it } from "vitest";
import { TodoList } from "../../document-models/todo-list/index.js";
import { TodoIndex } from "./processor.js";
import type { DB } from "./schema.js";

const driveId = "test-drive";
let db: IRelationalDb;

async function createProcessor() {
  db = createTestRelationalDb();
  const namespace = TodoIndex.getNamespace(driveId);
  const store = await db.createNamespace<DB>(namespace);
  const processor = new TodoIndex(namespace, {}, store, driveId);
  await processor.initAndUpgrade();
  return { processor, store };
}

afterEach(async () => {
  await db.destroy();
});

describe("TodoIndex", () => {
  it("writes a row for each item", async () => {
    const { processor, store } = await createProcessor();
    const { actions, reducer, utils } = TodoList;
    const document = reducer(
      utils.createDocument(),
      actions.addItem({ id: "item-1", label: "Milk" }),
    );

    await processor.onOperations(
      operationsWithContext(document).map((entry) => ({
        ...entry,
        context: {
          ...entry.context,
          resultingState: JSON.stringify(document.state),
        },
      })),
    );

    const rows = await store.selectFrom("todo_items").selectAll().execute();
    expect(rows).toHaveLength(1);
  });
});
```

- `operationsWithContext` leaves `context.resultingState` unset. A processor that parses it needs the state added, as in the preceding example. The example gives every operation the document's final state, as a replay with `replayState: "latest"` does.
- The operations arrive in timestamp order, on the `main` branch, with ordinals from 1.
- Calling `onOperations` directly skips the filter. Test the filter on its own when it matters.

## Test the deletion branch

`testOperation`, from the same module, makes a deletion action without a reducer:

```ts
// processors/todo-index/processor.test.ts, in a test
await processor.onOperations([
  testOperation({
    documentId: "doc-1",
    documentType: "acme/todo-list",
    type: "DELETE_DOCUMENT",
    scope: "document",
  }),
]);
```

Then check that the document's rows are gone.

## Run the tests

Run the project's `test` script, such as `npm run test`. It runs Vitest. See [Check your work](../01-get-started/07-check-your-work.md).
