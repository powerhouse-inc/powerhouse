---
title: Add a version
description: Add version n+1 of a document model by copying `v<n>/`, writing the upgrade transition, and listing the version in the model's `index.ts` and `upgrades/index.ts`. Read it when a change would break documents that already exist.
---

# Add a version

A document keeps the version it was created with, and hosts reduce it with that version's reducers until it is upgraded. To make a change that existing documents cannot follow, add a version. No command adds one. You copy the latest version and register the copy.

## Decide whether the change needs a version

Add a version when documents of the current version exist that you need to keep, and the change would break them. Such changes include:

- removing or renaming a state field, or changing its type;
- making an optional field required;
- removing or renaming an operation, or changing its input;
- changing what an existing operation does to the state.

While no document of the version exists outside your own machine, change the version in place.

## Copy the version

The steps add version 2 to a model named `Invoice`. For a later version, use its numbers.

1. Copy `document-models/invoice/v1/` to `document-models/invoice/v2/`.
2. In `v2/definition.ts`, set `version: 2`. Keep `id`, `name`, `description`, `extension` and `author` the same as in `v1`. Every version of a model must share them.
3. In `v2/index.ts`, rename the export `invoiceV1` to `invoiceV2`.
4. In the tests under `v2/tests/`, import `InvoiceV2` instead of `InvoiceV1`.
5. Make the change in `v2/definition.ts` and `v2/modules/`. Leave `v1/` as it is.

## Write the upgrade transition

The transition converts a version 1 document into a version 2 document. Patch both `state` and `initialState`, because replay starts from the stored `initialState`. Keep it pure: no dates, random values or I/O.

```typescript
// document-models/invoice/upgrades/v2.ts
import type { Action, DocumentOf, UpgradeTransition } from "document-model";
import type { InvoiceV1, InvoiceV2 } from "../index.js";

function upgradeReducer(
  document: DocumentOf<typeof InvoiceV1>,
  _action: Action,
): DocumentOf<typeof InvoiceV2> {
  return {
    ...document,
    state: {
      ...document.state,
      global: { ...document.state.global, currency: "USD" },
    },
    initialState: {
      ...document.initialState,
      global: { ...document.initialState.global, currency: "USD" },
    },
  };
}

export const v2: UpgradeTransition = {
  toVersion: 2,
  upgradeReducer,
  description: "Add the invoice currency.",
};
```

## Register the version

1. In `upgrades/index.ts`, import the transition, add the version to `supportedVersions`, and key the transition by the version:

   ```typescript
   // document-models/invoice/upgrades/index.ts
   import { latestVersionOf, type UpgradeManifest } from "document-model";
   import { v2 } from "./v2.js";

   const supportedVersions = [1, 2] as const;

   export const invoiceUpgradeManifest: UpgradeManifest<
     typeof supportedVersions
   > = {
     documentType: "acme/invoice",
     latestVersion: latestVersionOf(supportedVersions),
     supportedVersions,
     upgrades: { v2 },
   };
   ```

2. In `index.ts`, import `invoiceV2`, add it to `versions`, export `InvoiceV2`, and make `Invoice` the new version:

   ```typescript
   // document-models/invoice/index.ts
   import { defineDocumentModelFamily, materialize } from "document-model";
   import { invoiceUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
   import { invoiceV1 } from "./v1/index.js";
   import { invoiceV2 } from "./v2/index.js";

   const family = materialize(
     defineDocumentModelFamily({
       versions: [invoiceV1, invoiceV2],
       upgradeManifest: declaredUpgradeManifest,
     }),
   );

   export const InvoiceV1 = family.at(1);

   export const InvoiceV2 = family.at(2);

   export const Invoice = InvoiceV2;

   export const invoiceUpgradeManifest = family.upgradeManifest;
   ```

3. Run `ph generate document-model --all`. It adds `InvoiceV2` to `document-models/index.ts` and prints `Updated the exports of document model "Invoice"`.

The versions in `index.ts` must be consecutive and in ascending order. `supportedVersions` must list the same versions, and `upgrades` must hold one transition for each version after the first. `ph model check` reports a mismatch.

## Check the new version

- Run `ph model check`, `npm run tsc` and `npm run test:coverage`.
- Test the transition: create a version 1 document, upgrade it, and check its state.
- The scaffolded editor imports `Invoice`, so its types now follow version 2. Fix what `npm run tsc` reports in it.

New documents start at the latest version by default. An existing document moves to version 2 only when it is upgraded, for example through `client.write.upgradeDocument` on the reactor client, which dispatches an `UPGRADE_DOCUMENT` action.

## Upgrade existing documents

An upgrade adds an `UPGRADE_DOCUMENT` operation and runs the transition of each version between the document's version and the target. Upgrades only go up.

In Connect, the upgrade button of `DocumentToolbar` appears when a newer version of the document's model is installed and an upgrade path exists. It asks the user to confirm, then upgrades the document to the latest version.

In code, call `write.upgradeDocument(identifier, toVersion?, options?, signal?)` on the reactor client:

- Without `toVersion`, it upgrades to the latest version the reactor holds.
- It resolves once the upgrade is done, so the handle's stages are already settled. `handle.document()` returns the upgraded document.
- A document already at the target version gets a handle with an empty `jobId`.
- When another write lands between its read and the upgrade, it reads again and retries, up to `options.maxConflictRetries` times, 3 by default.
- It throws `DowngradeNotSupportedError` when `toVersion` is lower than the document's version.

In Connect code, `upgradeDocument(documentId, toVersion?)` from `@powerhousedao/reactor-browser` does the same and resolves to the upgraded document. See [Reactor client reference](../03-documents-and-drives/02-reactor-client-reference.md) for where code gets a client.

## Show a document's version status

`useDocumentVersionStatus(document)` from `@powerhousedao/reactor-browser` compares the document's version with the versions installed in Connect. It returns `undefined` while packages load, and otherwise one of:

| `kind` | Fields |
| --- | --- |
| `"current"` | `documentVersion` |
| `"upgrade-available"` | `documentVersion`, `latestVersion`, and `canUpgrade`, which is `true` when an upgrade path exists |
| `"unsupported"` | `documentVersion`, which is newer than every installed version, and `availableVersions` |

`getDocumentUpgradePreview(document, registry)` previews an upgrade to the latest version without storing it. Pass the registry from `useModelRegistry()`. It runs the transitions on a copy of the document and returns `fromVersion`, `toVersion`, `steps` with the `toVersion` and `description` of each transition, and the state paths it adds and removes, `addedFields` and `removedFields`. It returns `undefined` when the document is at the latest version or no upgrade path exists.
