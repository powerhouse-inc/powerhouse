---
title: Build an analytics processor
description: Record numeric series with metrics and dimensions from an analytics processor, clear a deleted document's series, and query them through the core `analytics` subgraph. Read it when you need totals or time series over documents.
---

# Build an analytics processor

An analytics processor writes values into the host's analytics store. The core `analytics` subgraph groups and sums them by period and dimension. Use it for totals and time series. For lists and lookups, use a [relational processor](03-relational-processors.md).

The examples use the processor that `ph generate processor --name "Todo Stats" --type analytics --document-types acme/todo-list` scaffolds, in `processors/todo-stats/`. Its class takes the `IAnalyticsStore` in its constructor, and the factory passes `module.analyticsStore`. Its `onOperations` clears a deleted document's values and leaves the rest to you.

## Shape a series value

Each value the processor records is an `AnalyticsSeriesInput`:

| Field | Meaning |
| --- | --- |
| `source` | An `AnalyticsPath` that names what recorded the value. Clearing a source removes its values. |
| `metric` | The name of the measure, such as `"ItemsAdded"`. |
| `value` | The number. |
| `start` | When the value applies, as a Luxon `DateTime`. `end` is optional. |
| `dimensions` | A record of `AnalyticsPath` values, one per dimension, such as `{ list: AnalyticsPath.fromString("todo/list/<id>") }`. Queries select and group by these paths. |
| `unit` | Optional. The unit of the value. |

An `AnalyticsPath` is a `/`-separated path. A query groups values by the first segments of a dimension's path.

Import `AnalyticsPath` and the types from `@powerhousedao/analytics-engine-core`. To build `start`, import `DateTime` from `luxon`. Add `luxon` to the project's dependencies and `@types/luxon` to its dev dependencies, because `luxon` ships no types.

## Record each value once

The host builds one processor per drive, and every drive's processor receives the operations of every drive. The analytics store keeps every value it receives. So when each processor records a value for an operation, the store holds that value once per drive, and a sum counts it once per drive. Vetra's Switchboard has at least two drives, so this happens in development too.

To count each value once, record each drive's values apart, and query one drive's values:

1. Pass the drive's id to the processor in `factory.ts`.
2. Put the drive's id in each value's source and in a `drive` dimension.
3. Select one drive in the query's `drive` dimension.

One drive's values are complete, because its processor received the operations of every drive. The example replaces the scaffold's `ph/doc/<documentId>` source and its deletion branch.

```ts
// processors/todo-stats/factory.ts
import type {
  IProcessorHostModule,
  ProcessorFactoryBuilder,
} from "@powerhousedao/reactor-browser";
import type { PHDocumentHeader } from "document-model";
import { TodoStats } from "./processor.js";

export const todoStatsFactoryBuilder: ProcessorFactoryBuilder =
  (module: IProcessorHostModule) => async (driveHeader: PHDocumentHeader) => [
    {
      processor: new TodoStats(module.analyticsStore, driveHeader.id),
      filter: {
        branch: ["main"],
        documentId: ["*"],
        documentType: ["acme/todo-list"],
      },
    },
  ];
```

```ts
// processors/todo-stats/processor.ts
import {
  AnalyticsPath,
  type AnalyticsSeriesInput,
  type IAnalyticsStore,
} from "@powerhousedao/analytics-engine-core";
import type {
  IProcessor,
  OperationWithContext,
} from "@powerhousedao/reactor-browser";
import { DateTime } from "luxon";

export class TodoStats implements IProcessor {
  constructor(
    private readonly analyticsStore: IAnalyticsStore,
    private readonly driveId: string,
  ) {}

  async onOperations(operations: OperationWithContext[]): Promise<void> {
    const drive = `ph/drive/${this.driveId}`;
    const inputs: AnalyticsSeriesInput[] = [];
    for (const { operation, context } of operations) {
      if (
        operation.action.type === "DELETE_DOCUMENT" ||
        operation.action.type === "PURGE_DOCUMENT"
      ) {
        await this.flush(inputs);
        const input = operation.action.input as { documentId?: string };
        const documentId = input.documentId ?? context.documentId;
        // This drive's own deletion clears all of its values.
        const source =
          documentId === this.driveId ? drive : `${drive}/doc/${documentId}`;
        await this.analyticsStore.clearSeriesBySource(
          AnalyticsPath.fromString(source),
          true,
        );
        continue;
      }
      if (context.scope !== "global") continue;
      if (operation.action.type !== "ADD_ITEM") continue;
      inputs.push({
        source: AnalyticsPath.fromString(`${drive}/doc/${context.documentId}`),
        metric: "ItemsAdded",
        value: 1,
        start: DateTime.fromISO(operation.timestampUtcMs),
        dimensions: {
          drive: AnalyticsPath.fromString(drive),
          list: AnalyticsPath.fromString(`todo/list/${context.documentId}`),
        },
      });
    }
    await this.flush(inputs);
  }

  onDisconnect(): Promise<void> {
    return Promise.resolve();
  }

  private async flush(inputs: AnalyticsSeriesInput[]): Promise<void> {
    if (inputs.length === 0) return;
    await this.analyticsStore.addSeriesValues(inputs.splice(0));
  }
}
```

- `clearSeriesBySource` clears a source and every source under it. `ph/drive/<driveId>` clears all of one drive's values, and `ph/drive/<driveId>/doc/<documentId>` clears one document's values in that drive.
- `flush` adds the values collected so far before a clear, so a value from earlier in the batch isn't added back after it.
- The analytics scaffold's filter sets no `scope`, so the processor receives operations of every scope. Check `context.scope` before you count.
- Delivery is at least once, and a processor that starts over, as after a code change while Vetra runs, receives every operation again. A count like this one then counts those operations again.

Another way is a factory that returns the record for one drive and `[]` for the others, such as by `driveHeader.slug`. One processor then records each value once. On a Switchboard that has no such drive, nothing is recorded.

## Query the series

The core `analytics` subgraph serves the series in Switchboard, at `/graphql/analytics` and in the supergraph. A processor must run in Switchboard for its values to be there.

```graphql
query {
  analytics {
    series(
      filter: {
        start: "2026-01-01"
        end: "2026-12-31"
        granularity: monthly
        metrics: ["ItemsAdded"]
        dimensions: [
          { name: "drive", select: "ph/drive/<driveId>", lod: 3 }
          { name: "list", select: "todo/list", lod: 3 }
        ]
      }
    ) {
      period
      rows {
        metric
        value
        sum
        dimensions { name path }
      }
    }
  }
}
```

Replace `<driveId>` with the id of a drive on that Switchboard, such as the drive that holds the documents.

- `granularity` is one of `hourly`, `daily`, `weekly`, `monthly`, `quarterly`, `semiAnnual`, `annual` or `total`.
- Each entry of `dimensions` selects the values whose path for that dimension starts with `select`. A value must match every entry. `lod` is the number of path segments to group by. Here the `list` entry's `lod: 3` gives one row per list, and `lod: 2` would give one row for all lists. The filter needs at least one dimension.
- In each row, `value` is the total within the period, and `sum` is the running total from the first value to the end of the period.
- `analytics { metrics }` lists the metrics in the store, and `analytics { dimensions }` lists the dimensions and their values.

Only a caller with policy-wide read access may query `analytics`. Under the `OPEN` policy that is every caller. Under the other policies it is the addresses in `ADMINS`. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).
