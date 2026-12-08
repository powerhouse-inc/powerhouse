---
title: Build a relational processor
description: Define a relational processor's tables in a migration, generate their types with `ph generate migration-file`, write rows in `onOperations`, choose the namespace, and read the tables in Connect. Read it when you build a read model with SQL tables.
---

# Build a relational processor

A relational processor writes rows into tables you define, in a namespace of the relational database. It extends `RelationalDbProcessor<DB>` from `@powerhousedao/shared/processors`, where `DB` maps each table name to its row type.

The examples use the processor that `ph generate processor --name "Todo Index" --type relationalDb --document-types acme/todo-list` scaffolds, in `processors/todo-index/`.

## Define the tables

Define the tables in `up` in `migrations.ts`, with the Kysely schema builder. The scaffold's `documents` table is an example. Replace it with your own tables, and change the scaffold's insert in `processor.ts` and its starter test to match.

```ts
// processors/todo-index/migrations.ts
import type { IRelationalDb } from "@powerhousedao/reactor-browser";

export async function up(db: IRelationalDb<any>): Promise<void> {
  await db.schema
    .createTable("todo_items")
    .addColumn("document_id", "varchar(255)", (col) => col.notNull())
    .addColumn("item_id", "varchar(255)", (col) => col.notNull())
    .addColumn("label", "text", (col) => col.notNull())
    .addColumn("done", "boolean", (col) => col.notNull())
    .addPrimaryKeyConstraint("todo_items_pk", ["document_id", "item_id"])
    .ifNotExists()
    .execute();
}

export async function down(db: IRelationalDb<any>): Promise<void> {
  await db.schema.dropTable("todo_items").execute();
}
```

- The factory runs `up` each time it builds the processor, through `initAndUpgrade()`. Nothing else runs it, so keep that call in `factory.ts`. End every `createTable` with `.ifNotExists()`, so a second run changes nothing.
- Give every table a `document_id` or a `documentId` column. When a document is deleted, `deleteDocumentRows` deletes its rows from every table that has one of those columns.

## Generate the table types

After each change to `migrations.ts`, generate `schema.ts` from it:

```sh
ph generate migration-file --path processors/todo-index/migrations.ts
```

The command overwrites `processors/todo-index/schema.ts` with an interface per table, named like `TodoItemsTable`, and the `DB` interface that maps table names to them. It prints `Schema types generated at <path>`. To write the types to another file, add `--schema-file <path>`.

## Write rows

In `onOperations`, write with `this.relationalDb`, a Kysely instance typed by `DB`. Keep the scaffold's branch for `DELETE_DOCUMENT` and `PURGE_DOCUMENT` first in the loop. See [Filter operations](05-filter-operations.md#handle-deleted-documents).

This example keeps one row per item of a `TodoList` document. `TodoList` is the document model that `ph generate document-model --name TodoList` scaffolds. `processor.ts` imports `TodoList` from `../../document-models/todo-list/index.js`, and the type `GlobalStateOf` from `document-model`.

```ts
// processors/todo-index/processor.ts, inside the loop of onOperations
if (context.scope !== "global" || !context.resultingState) continue;
const state = JSON.parse(context.resultingState) as {
  global: GlobalStateOf<typeof TodoList>;
};
for (const item of state.global.items) {
  await this.relationalDb
    .insertInto("todo_items")
    .values({
      document_id: context.documentId,
      item_id: item.id,
      label: item.label,
      done: item.done,
    })
    .onConflict((oc) =>
      oc
        .columns(["document_id", "item_id"])
        .doUpdateSet({ label: item.label, done: item.done }),
    )
    .execute();
}
```

- `context.resultingState` is a JSON string of the document's state after the operation, with a key per scope. A replay can leave it out, so check for it. See [How processors work](01-how-processors-work.md#replays).
- The same operation can arrive twice. Upsert, as the preceding example does, or insert with `.onConflict((oc) => oc.doNothing())`.
- This example adds and updates rows. To remove an item's row when the item leaves the list, delete the document's rows that aren't in the new state.

## Choose the namespace

Each drive's processor writes into its own namespace, named `<ClassName>_<driveId>` with the dashes of the drive id turned into underscores. The factory opens it with `module.relationalDb.createNamespace`.

Every drive's processor receives the documents of every drive, so each namespace holds the same rows. To keep one copy, override the static `getNamespace` to return one name for all drives. Keep its `driveId` parameter, because the factory passes it:

```ts
// processors/todo-index/processor.ts, in the TodoIndex class
static override getNamespace(_driveId: string): string {
  return "TodoIndex";
}
```

With one shared namespace, the scaffold's deletion branch no longer drops the namespace when a drive is deleted. It deletes the rows of the deleted document instead.

`clear()` drops the namespace and runs `up` again, so a replay from the first operation rebuilds the tables.

## Read the tables

- In a subgraph: `TodoIndex.query(driveId, subgraph.relationalDb)`. See [Serve processor data from a subgraph](../06-subgraphs/05-serve-processor-data.md). The processor must run in Switchboard.
- In an editor in Connect: `createProcessorQuery` from `@powerhousedao/reactor-browser` turns the class into a hook. The processor must run in Connect.

```ts
// editors/todo-list-editor/use-todo-items.ts
import { createProcessorQuery } from "@powerhousedao/reactor-browser";
import { TodoIndex } from "../../processors/todo-index/index.js";

const useTodoIndexQuery = createProcessorQuery(TodoIndex);

export function useTodoItems(driveId: string) {
  const { result, isLoading, error } = useTodoIndexQuery(driveId, (db) =>
    db.selectFrom("todo_items").selectAll().compile(),
  );
  return { rows: result?.rows ?? [], isLoading, error };
}
```

The hook runs the query on the browser's database and updates when the rows change. Both query builders read only. They have `selectFrom`, `selectNoFrom`, `with` and `withRecursive`.
