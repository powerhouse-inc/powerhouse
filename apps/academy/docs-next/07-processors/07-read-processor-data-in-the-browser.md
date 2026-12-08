---
title: Read processor data in the browser
description: Read a relational processor's tables in an editor or a drive app in Connect with `createProcessorQuery`, `useRelationalQuery` and `useRelationalDb` from `@powerhousedao/reactor-browser`, and pass values to a live query. Read it when an editor shows data that a processor builds.
---

# Read processor data in the browser

A relational processor that runs in Connect writes its tables into a PGlite database in the browser. An editor or a drive app reads them with hooks from `@powerhousedao/reactor-browser`. The hooks run a live query, so the component updates when the rows change.

The processor must have `connect` in `--apps`, or an entry in `processors/connect.ts`. See [Create a processor](02-create-a-processor.md). Each browser builds its own tables, from the operations of the documents it has.

The examples read the `TodoIndex` processor of [Build a relational processor](03-relational-processors.md), with its `todo_items` table.

## Make a hook for a processor

`createProcessorQuery(ProcessorClass)` returns a hook for that processor's tables. Call it once, outside a component. The hook takes the drive's id, a query callback, and optional parameters:

```ts
// editors/todo-list-editor/use-open-items.ts
import { createProcessorQuery } from "@powerhousedao/reactor-browser";
import { TodoIndex } from "../../processors/todo-index/index.js";

const useTodoIndexQuery = createProcessorQuery(TodoIndex);

export function useOpenItems(driveId: string, documentId: string) {
  const { result, isLoading, error } = useTodoIndexQuery(
    driveId,
    (db, parameters) =>
      db
        .selectFrom("todo_items")
        .selectAll()
        .where("document_id", "=", parameters.documentId)
        .where("done", "=", false)
        .compile(),
    { documentId },
  );
  return { rows: result?.rows ?? [], isLoading, error };
}
```

- The callback receives a read-only query builder for the drive's namespace. It has `selectFrom`, `selectNoFrom`, `with` and `withRecursive`. End it with `.compile()`.
- `result` is `null` until the first answer. `result.rows` holds the rows, typed by the processor's `DB`.
- `isLoading` is `true` until the database is open and the first answer arrives. `error` holds a failed query.

## Pass values to the query

The hook keeps the first callback it receives until the parameters change. It compares the parameters by value, so a new object with the same values changes nothing. Pass every value the query needs in the parameters, as the preceding example passes `documentId`. A value the callback reads from the component instead stays at its value on the first render.

The drive's id is the hook's first argument. A new drive id runs the query again.

## Use the query hook without a factory

`useRelationalQuery(ProcessorClass, driveId, queryCallback, parameters)` is the hook that `createProcessorQuery` wraps. It runs the query again each time `queryCallback` or `parameters` is a new object. In a component, wrap them in `useCallback` and `useMemo`, or the query runs on every render.

```ts
// editors/todo-list-editor/use-all-items.ts
import { useRelationalQuery } from "@powerhousedao/reactor-browser";
import type { IRelationalQueryBuilder } from "@powerhousedao/shared/processors";
import { useCallback } from "react";
import { TodoIndex } from "../../processors/todo-index/index.js";
import type { DB } from "../../processors/todo-index/schema.js";

export function useAllItems(driveId: string) {
  const query = useCallback(
    (db: IRelationalQueryBuilder<DB>) =>
      db.selectFrom("todo_items").selectAll().compile(),
    [],
  );
  const { result, isLoading, error } = useRelationalQuery(
    TodoIndex,
    driveId,
    query,
  );
  return { rows: result?.rows ?? [], isLoading, error };
}
```

## Open the database

`useRelationalDb()` returns `{ db, isLoading, error }`. `db` is the browser's relational database, or `null` while it opens. The query hooks use it. To read once without a live query, query a processor's namespace through it:

```ts
// editors/todo-list-editor/count-items.ts
import type { IRelationalDb } from "@powerhousedao/shared/processors";
import { TodoIndex } from "../../processors/todo-index/index.js";

export async function countItems(db: IRelationalDb, driveId: string) {
  const rows = await TodoIndex.query(driveId, db)
    .selectFrom("todo_items")
    .selectAll()
    .execute();
  return rows.length;
}
```

Write to a processor's tables only from the processor. `useRelationalDb({ onPoisoned })` calls `onPoisoned(cause)` once if the browser's database session fails and can no longer be used.

## When the query fails

When the processor hasn't created its tables in this browser yet, the query fails with `relation "…" does not exist`. The hook tries again five times, 200 ms apart, while the processor's migration runs. After that, `error` holds the failure. Check that the processor runs in Connect, and that the drive id names a drive in this browser.

An analytics processor's series are read from Switchboard's core `analytics` subgraph. See [Build an analytics processor](04-analytics-processors.md).
