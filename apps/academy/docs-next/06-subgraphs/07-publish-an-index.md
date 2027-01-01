---
title: Publish an index through a subgraph
description: Use schema.indexQueries to serve an index over GraphQL. Configure the host route, check source permissions, and test the published page.
---

# Publish an index through a subgraph

Use `schema.indexQueries` in a `Subgraph` class to expose a typed lookup. The reactor serves the index. The host decides which fields a caller can use.

If you maintain a package that uses `defineIndexSubgraph`, [migrate the index subgraph](../13-legacy-and-migration/05-migrate-index-subgraphs.md) before you upgrade.

## Declare the field

1. [Add the invoice index](../02-document-models/10-add-an-index.md) called `byStatus`.
2. Run `ph generate subgraph --name Billing`.
3. Replace the example class in `subgraphs/billing/index.ts`. Keep the export name that the command generated.

```ts
// subgraphs/billing/index.ts
import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { InvoiceV1 } from "../../document-models/invoice/index.js";

export class BillingSubgraph extends Subgraph {
  static override readonly subgraphName = "billing";

  static override getSchema(
    schema: SchemaBuilder<BillingSubgraph>,
  ): readonly SubgraphSchemaEntry<BillingSubgraph>[] {
    return schema.indexQueries("billing", {
      typeName: "BillingQueries",
      fields: {
        invoices: { index: InvoiceV1.indexes.byStatus, keyNames: ["status"] },
      },
    });
  }
}
```

The container is `Query.billing`. The data field is `BillingQueries.invoices`. The name in `keyNames` applies to the filter and the result key. To add fields to an existing schema, spread the entries from `schema.indexQueries` into the array that `getSchema` returns.

Run `ph model inspect --json` and find `BillingQueries.invoices` in `publications`. If the field is missing, check that `subgraphs/index.ts` exports the class. The generator maintains that file for you. A package with a hand-written entry can also declare the class directly there.

## Configure the host

Install the package on the host. Choose which fields the host serves.

```ts
import type { IndexRoutesConfig } from "@powerhousedao/reactor-api";

export const indexes: IndexRoutesConfig = {
  routes: [
    { kind: "graphql", fields: [["billing", "BillingQueries.invoices"]] },
  ],
};
```

The first string identifies the subgraph. The second names the type and field. Publication in the package alone grants no access.

- If you start Switchboard in code, pass `{ indexes }` in the first argument to `startSwitchboard` from `@powerhousedao/switchboard/server`.
- For a Switchboard member in `ph run`, put the same routes under `config.switchboard.indexes` on that member. A higher configuration layer replaces the whole section.
- If you start Reactor API directly, pass `indexes` in its configuration.

To support a remote reactor client, add a `typed` route for the plan. For this invoice model, the entry is `{ kind: "typed", plans: [["acme/invoice", 1, "byStatus"]] }`. Approve the two routes separately.

## Limit access

The host checks the plan and the caller's access to the source documents. A join requires access to the documents on both sides.

- To limit the index to an audience across routes, add `.access({ audience: "finance" })` to the index declaration.
- To limit one GraphQL field, add `audience: "finance"` next to `index` in that field.
- For either choice, map `finance` in `indexes.audiences` to a policy name and version. For example, use `{ finance: { policy: "billing-readers", version: 3 } }`. The host must resolve the reference to a caller check.

In Switchboard, pass `{ indexAccess: { resolvePolicy } }` as the second argument to `startSwitchboard`. Put any extra route and source checks in `indexAccess.admit` and `indexAccess.authorize`. These functions run in host code. A configuration file alone can't supply them. In Reactor API, use the same functions under `indexes`.

To apply a policy to in-process reads as well, set `indexPolicy` in the second argument when Switchboard creates the reactor. If you supply a reactor, call `withIndexPolicy` on its builder instead.

A field audience can narrow access. It can't grant access to an invoice. See [Check the caller in a subgraph](04-authorization.md) for fields with your own resolvers.

## Reload a published index

During development, you can reload a subgraph and its model in either order. A field waits for its index to load. While the gateway updates its schema, a query that uses the field can return `INDEX_UNAVAILABLE`. Repeat the query after the update succeeds.

If two packages export the same index, both must agree on its definition. The host keeps the last working version during a conflicting edit and logs `PH-DM-INDEX-EXPORT`. Fix the conflicting declaration and save it. The development server reads the packages together on the next change.

The host remembers which plan and schema it approved at startup. Changing the meaning of `BillingQueries.invoices` suspends access to the index fields on that subgraph. Check the host log for `PH-DM-INDEX-BINDING`. Restore the original definitions, or review the new binding with `ph model inspect --json`, check the [release build](../01-get-started/08-build-and-publish.md) and restart the host with the intended route. Changing the field's name also requires updating the route.

## Check the result

Run a query with a caller who can read a sent invoice.

```graphql
query SentInvoices {
  billing {
    invoices(
      eq: { status: SENT }
      consistency: COMPLETE
      failOnProjectionError: true
      limit: 25
    ) {
      results {
        documentId
        key { status }
      }
      coverage
      partial
      nextCursor
    }
  }
}
```

Expect the readable invoice in `results`. Deny that caller access to the invoice and repeat the query. The invoice must disappear even if another caller can still see it.

To read another page, pass `nextCursor` as `cursor` and keep the same filters. Stop when `nextCursor` is `null`. Use a [snapshot](../03-documents-and-drives/09-read-an-index.md#count-all-matching-lines) to count results across pages.
