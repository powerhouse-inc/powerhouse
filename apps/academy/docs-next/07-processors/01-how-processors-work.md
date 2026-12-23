---
title: How processors work
description: What a processor receives and when, how a factory makes one processor per drive, the difference between relational and analytics processors, where processors run, where a new processor starts, and what replays, clears, and errors do. Read it before you design a processor or a query over its data.
---

# How processors work

A processor receives the operations of documents and derives data from them: rows in tables, or analytics series. A document model's reducers decide what a document holds. A processor builds a view across many documents, which a subgraph or an editor then reads.

## What a processor receives

The host calls `onOperations(operations)` with each batch of operations that match the processor's filter. Each item is `{ operation, context }`:

| Field | Value |
| --- | --- |
| `operation.action` | The action: `type`, `input`, `scope`, `timestampUtcMs`. |
| `operation.index`, `operation.timestampUtcMs` | The operation's place in its scope, and when it happened. |
| `context.documentId`, `context.documentType` | The document the operation belongs to. |
| `context.scope`, `context.branch` | The scope, such as `global` or `document`, and the branch, such as `main`. |
| `context.ordinal` | A number that increases across all documents and scopes. |
| `context.resultingState` | A JSON string of the document's state after the operation, with a key per scope and the `header`. A replay can leave it out. |

The host delivers under these rules:

- Delivery is at least once. The same operation can arrive twice, so write in a way that a repeat changes nothing, such as an upsert.
- Within one document's scope and branch, operations arrive in order. Across documents there is no order.
- One `onOperations` call runs at a time. The next starts after the previous one resolves.

The filter decides which operations a processor gets. See [Filter operations](05-filter-operations.md).

## One processor per drive

A processor comes from a factory, in three steps:

1. The host calls the factory builder in `processors/<name>/factory.ts` once, with its module.
2. The builder returns a factory. The host calls it once for each drive, with the drive's header.
3. The factory returns records: `{ processor, filter }`, plus the optional `startFrom`, `replayState` and `id`.

The module gives the factory what a processor needs:

| Member | What it is |
| --- | --- |
| `module.relationalDb` | The relational database. A factory opens a namespace in it. |
| `module.analyticsStore` | The analytics store. |
| `module.processorApp` | `"switchboard"` or `"connect"`. |
| `module.read` | A reactor read client, for reading documents. |
| `module.dispatch` | Writes: `execute`, `createInDrive` and `deleteDocument`. |
| `module.getReadModel(name)` | A read model of the reactor, such as `"document-view"` or `"document-indexer"`. |
| `module.http` | The package's HTTP routes and webhooks. `undefined` in Connect. |
| `module.host` | The host's own key and address. `undefined` in Connect, and on a host without a key. |
| `module.attachments` | The attachment client. |

[Create a processor](02-create-a-processor.md) shows how to use them. Processors are how a project builds read models of its own. [How the reactor stores documents](../03-documents-and-drives/01-how-the-reactor-stores-documents.md) explains the reactor's built-in read models.

The host makes a processor for each drive, but no filter field names a drive. Every drive's processor receives the matching operations of documents in every drive, whatever its type:

- A relational processor writes into its own drive's namespace, so each namespace holds rows for documents of all drives. A query by drive id alone doesn't return the documents of that drive. [Serve processor data from a subgraph](../06-subgraphs/05-serve-processor-data.md) shows how to scope rows to one drive.
- An analytics processor writes into one store that all drives share, so the store holds each value once per drive. [Build an analytics processor](04-analytics-processors.md#record-each-value-once) shows how to count each value once.

## Relational and analytics processors

| | Relational processor | Analytics processor |
| --- | --- | --- |
| Writes | Rows in tables you define, with Kysely. | Numeric series by metric and dimension. |
| Storage | One namespace per drive in the relational database. | The host's analytics store. |
| Read by | A subgraph, or an editor in Connect. | The core `analytics` subgraph. |
| Use it for | Lists, indexes, and lookups across documents. | Totals and time series. |

See [Build a relational processor](03-relational-processors.md) and [Build an analytics processor](04-analytics-processors.md).

## Where processors run

A processor runs in Switchboard, in Connect, or in both. `--apps` sets where:

- `switchboard`: in Switchboard. Choose it when a subgraph serves the data.
- `connect`: in each Connect user's browser, with a database in the browser. Choose it when an editor reads the data in Connect.

`processors/factory.ts` loads `processors/connect.ts` in Connect and `processors/switchboard.ts` everywhere else. Each of those files lists the factory builders of the processors that run there.

## Where a processor starts

The host keeps a cursor for each processor: the last operation it delivered. After a restart, the processor continues from its cursor and receives the operations it missed. A processor without a cursor, such as a new one, starts where its record's `startFrom` says:

| `startFrom` | The processor receives |
| --- | --- |
| `"beginning"` (the default) | Every matching operation from the first one, so it replays the history that exists. |
| `"current"` | Only operations after it starts. For a drive created after the factory registered, the operations from the drive's creation on. |

Operations before that starting point never reach the processor, a rerun included.

## Replays

A replay delivers operations the host reads back from its operation index: a processor's first catch-up, the catch-up after a restart, a retry, and a rerun. A live delivery carries `context.resultingState`. On a replay it depends on the record's `replayState`:

| `replayState` | A replay delivers |
| --- | --- |
| `latest` (the default) | Every operation, with the document's latest state, which can be newer than the operation. |
| `collapse` | One delivery per document stream, with the latest state. Use it when the output depends on the latest state alone. |
| `exact` | Every operation, with the state at its own revision. Slower. |
| `operations` | Every operation, without state. |

A processor that records how values changed over time needs `exact`.

The host replays only a few processors at once. Those with `operations` go first, and a slower replay lets them in after its current page. A new package version replays its processors, so an app whose index must be up to date soon after an update gains from `operations`.

## Clear and rebuild

A processor can implement `clear()`, which erases everything it derived. A rerun with clear calls it, then replays the processor from its starting point. Processors of one drive and one factory that return the same `clearScope` share what they derived, so the host clears and replays them together. A processor without `clearScope` shares only with records that hold the same instance.

A relational processor has both. `clearScope` is its namespace, and `clear()` drops the namespace and runs `up` again. The analytics scaffold has neither, so a rerun with clear refuses it.

## Deletion and errors

A processor erases a deleted document's data itself, when the deletion's operation arrives. See [Filter operations](05-filter-operations.md#handle-deleted-documents).

When `onOperations` throws, the host marks the processor errored, logs `Processor '<id>' failed at ordinal <n>: <error>`, and stops delivering to it. The processor stays errored after a restart of the host. Retrying it is an admin operation of the host's inspection API, and no `ph` command runs it.

In Switchboard, the `inspection-admin` subgraph has these mutations. Switchboard serves it with `INSPECTION_ADMIN_ENABLED=true`, and only the addresses in `ADMINS` may call it.

- `inspectionRetryProcessor(processorId)` clears the error and replays from the processor's cursor.
- `inspectionRerunProcessor(processorId, clear, fromOrdinal)` replays the processor. With `clear: true`, it clears and rebuilds it. Otherwise it moves the cursor back to `fromOrdinal` and delivers every matching operation after it again.

When the processors' code changes while Vetra runs, Switchboard loads the factories again and drops their cursors. Each processor then starts over, errored or not, as its `startFrom` says. With the default, `"beginning"`, it starts at the first operation. The tables and the analytics store keep what the processor wrote before, and the processor now receives those operations a second time.
