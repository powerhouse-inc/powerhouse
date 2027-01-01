---
title: Combine document models in an index
description: Join invoices to customers with `defineIndex`, reuse a computed key with `from`, and export the package index. Read it for a lookup that depends on more than one document.
---

# Combine document models in an index

Declare a package index in `indexes/index.ts` when the result depends on other documents. The reactor tracks each source. A change to a customer can change a match even if the invoice stays the same.

## Name the sources

Use a fixed version of each model. Import the versions from their [model entry files](08-use-a-document-model-in-code.md). Codegen imports `indexes/index.ts` from `document-models/index.ts`. Importing that generated file here creates a cycle.

This example uses two models.

- [InvoiceV1](10-add-an-index.md) stores the customer's document ID in `recipient`. Its `byBalance` index computes `OPEN` or `CLOSED`.
- `CustomerV1` has a required `country` string in `state.global`.

## Join the sources

```ts
// indexes/index.ts
import { defineIndex, from } from "document-model";
import { CustomerV1 } from "../document-models/customer/index.js";
import { InvoiceV1 } from "../document-models/invoice/index.js";

export const byCountryAndBalance = defineIndex({
  name: "byCountryAndBalance",
  sources: {
    invoice: InvoiceV1,
    customer: CustomerV1,
    balance: from(InvoiceV1.indexes.byBalance, (hit) => ({
      balance: hit.key[0],
    })),
  },
  query: ({ db }) =>
    db.selectFrom("invoice")
      .innerJoin("customer", "customer.$id", "invoice.recipient")
      .innerJoin("balance", "balance.$id", "invoice.$id")
      .select(["customer.country", "balance.balance"]),
  key: ["country", "balance"],
});
```

The export name must match `name`. Each source name becomes a table name in the query. `$id` is the document ID. `from` maps a hit to columns and keeps the identity of its source.

The query uses Kysely syntax. Return the query builder from `query`. The compiler checks the operations, fields, and key types. You don't open a database connection or call `execute()`.

The two inner joins require both matches. An invoice with a missing customer has no result. The same holds if the caller lacks access to that customer. The reactor checks each source before it evaluates the join.

## Verify the lookup

1. Run `ph model check --json`. If a diagnostic names an export, check `indexes/index.ts` and the name of the declaration.
2. Run `ph model inspect --json`. Find `byCountryAndBalance` under `packageIndexes`. Check that the sources point to the intended versions.
3. Run `ph generate document-model --all` to refresh the exports. [Build the package](../01-get-started/08-build-and-publish.md#release-a-package-with-indexes). Use `indexes.byCountryAndBalance` from the generated `document-models/index.ts` in a [reactor query](../03-documents-and-drives/09-read-an-index.md).
4. Create a customer with `country` set to `"DE"`. Set a draft invoice's `recipient` to that customer's ID. Query with `eq: ["DE", "OPEN"]` and `consistency: "complete"`.
5. Change the country to `"PT"`. Pass the write receipt's `token` as `consistencyToken`. Check that the old key loses the invoice and `["PT", "OPEN"]` gains it.

## Use the installed package

For a package called `academy-invoices`, import `indexes` from `academy-invoices/document-models`. When you create the reactor, pass `[{ packageName: "academy-invoices", subpath: "document-models" }]` to `withDocumentModelSources` on the builder. The host loads the package's indexes with the models.

Passing the two model objects directly gives the reactor their own indexes. To add a separate package export in that setup, call `withModelIndexes({ packageName: "academy-invoices", indexes })` on the same builder.

## Choose when to maintain the join

Start with the default execution mode. For a high volume of repeated reads, try `execution: "materialized"` on the declaration. Check the plan on your host. A materialized plan keeps data that helps find affected documents. A write to one customer can affect every invoice for that customer.

Compare both modes with the same callers and inputs. Measure the cost of writes, rebuilds, and reads. A materialized plan still checks the caller's permissions at read time.
