---
title: Read an index
description: Call `queryIndex` on a reactor client, read after a write, page through a snapshot, and diagnose incomplete results. Read it before you use an index to make a decision.
---

# Read an index

Pass a handle from a [document model](../02-document-models/10-add-an-index.md) or a [package index](../02-document-models/11-combine-indexes.md) to `client.read.queryIndex`. Use the [reactor client](02-reactor-client-reference.md) for the caller who needs the results.

These Node.js examples run in an application that installed the [built package](../01-get-started/08-build-and-publish.md#release-a-package-with-indexes) `academy-invoices`. Use the same release as the host. Run `ph model inspect acme/invoice@1 --json` in the model project to find the import for each handle.

## Find matching items

This example finds lines with a quantity of at least ten in sent invoices. The key is `[status, quantity]`.

```ts
// large-orders.ts
import {
  supportsModelIndexes,
  type IReactorClient,
} from "@powerhousedao/reactor";
import { InvoiceV1 } from "academy-invoices/document-models";

export async function largeOrders(client: IReactorClient) {
  if (!supportsModelIndexes(client.read)) {
    throw new Error("This client cannot query document indexes");
  }
  return client.read.queryIndex(InvoiceV1.indexes.byQuantity, {
    prefix: ["SENT"],
    range: { gte: 10 },
    limit: 25,
  });
}
```

The page contains `results`. Each hit has a `documentId`, `branch`, and `key`. This index also returns the line ID and `value.description`. Keep hits from different lines even when the document ID and key match.

| To find | Supply |
| --- | --- |
| A complete key | `eq: ["SENT", 10]` |
| All quantities for one status | `prefix: ["SENT"]` |
| Quantities from ten through nineteen | `prefix: ["SENT"], range: { gte: 10, lt: 20 }` |
| The same matches in reverse order | Add `direction: "desc"` to the query. |

Use `eq` alone or combine `prefix` with a range on the next key part. The bounds keep their meaning when you reverse the order.

## Choose the coverage

- For a list that can lag behind writes, use the default `"eventual"` coverage of this index. A missing row can still be pending.
- To decide whether a readable match exists, set `consistency: "complete"` and `failOnProjectionError: true`. Check that the page reports `coverage: "complete"` and `partial: false`. A failed read gives you no answer.
- To include a specific write, pass the receipt's `token` as `consistencyToken`. Wait for the write to succeed first. The token covers that write. Other documents can still lag on an eventual read.

A complete result covers what the caller can read. An empty result doesn't prove that a key is unique across the reactor.

## Wait for the first build

A write can be readable while an index is still building. Even a complete read can return `INDEX_BUILDING` before the host publishes its first set of results.

This Node.js example reads [higher-priority invoices](../02-document-models/10-add-an-index.md#calculate-a-key-from-several-items). It allows five seconds for the whole request. When the session ends, cancel the request with `controller.abort()` on the caller's `AbortController`. Each retry uses the same client and key.

```ts
// higher-priority.ts
import { setTimeout as delay } from "node:timers/promises";
import {
  isIndexError,
  supportsModelIndexes,
  type IReactorClient,
} from "@powerhousedao/reactor";
import { InvoiceV1 } from "academy-invoices/document-models";

export async function higherPriority(client: IReactorClient, caller: AbortSignal) {
  if (!supportsModelIndexes(client.read)) {
    throw new Error("This client cannot query document indexes");
  }
  const signal = AbortSignal.any([caller, AbortSignal.timeout(5000)]);
  let wait = 25;
  for (;;) {
    signal.throwIfAborted();
    try {
      return await client.read.queryIndex(InvoiceV1.indexes.byPriority, {
        eq: ["HIGHER"],
        consistency: "complete",
        failOnProjectionError: true,
        signal,
      });
    } catch (error) {
      if (!isIndexError(error) || !error.retryable || error.code !== "INDEX_BUILDING") {
        throw error;
      }
      await delay(wait, undefined, { signal });
      wait = Math.min(wait * 2, 250);
    }
  }
}
```

Retry only the read. Repeating the write can apply an edit twice.

## Count all matching lines

Use `snapshot: true` to keep the same data across pages. A snapshot requires complete coverage and a successful projection of each relevant input.

```ts
// count-lines.ts
import {
  supportsModelIndexes,
  type IReactorClient,
} from "@powerhousedao/reactor";
import { InvoiceV1 } from "academy-invoices/document-models";

export async function countLines(client: IReactorClient) {
  if (!supportsModelIndexes(client.read)) {
    throw new Error("This client cannot query document indexes");
  }
  let page = await client.read.queryIndex(InvoiceV1.indexes.byQuantity, {
    prefix: ["SENT"],
    snapshot: true,
    limit: 25,
  });
  let total = page.results.length;
  while (page.next) {
    page = await page.next();
    total += page.results.length;
  }
  return total;
}
```

The caller's access can change during a snapshot. If a page fails, discard the count. For `INDEX_CURSOR_STALE`, start a new count from the first page. Keep the latest cursor from a successful page. After you use a cursor, the host can reclaim it to make room for the next page or a new export.

A live query sees current data on each page. A key that moves during the scan can appear twice or disappear.

## Diagnose a missing result

1. Call `client.read.inspectIndexes()`. The catalog lists the indexes available to the caller.
2. Call `client.read.explainIndex(handle, options)` with the same query. Check the order, supported modes, and page limits.
3. Check the document version, branch, drive, and folder. Check access to each source of a join.
4. Check `coverage` and `partial`. Try the complete, strict read before you treat a missing row as a decision.

| Error | Next step |
| --- | --- |
| `INDEX_BUILDING` | [Wait for the first build](#wait-for-the-first-build) within the original deadline. |
| `INDEX_DENIED` | Check the caller and [host route](../06-subgraphs/07-publish-an-index.md#configure-the-host). A missing route can give the same answer. |
| `INDEX_PLAN_MISMATCH` | Check the package version and import path. A standalone script that imports raw source misses the compiled selector. |
| `INDEX_INCOMPLETE` | Check the projection and the failing input. |
| `INDEX_LIMIT` | Check the host and declaration limits before you reduce the page or split the query. |
| `INDEX_UNAVAILABLE` | Check the host's ability to serve the requested coverage. Keep the same coverage when you retry. |
