---
title: List documents of one type across drives
description: List every document of one document model from all drives with `useDocumentsOfType`, page through them, link to each one, and create one. Read it when a Connect page shows documents from several drives.
---

# List documents of one type across drives

`useDocumentsOfType` from `@powerhousedao/reactor-browser` takes a document model and returns its documents from every drive, one page at a time, typed by the model. Pass the constant that `document-models/<name>/index.ts` exports, such as `ProductionLedger` for a model named `ProductionLedger`.

## List the documents

1. Load the first page in the route's `loader` with `loadDocumentsOfType`, so the page doesn't suspend.
2. Read the list in the component with `useDocumentsOfType`, with the same `limit`.

```tsx
// hosts/connect/routes/_app/ledgers.tsx
import {
  loadDocumentsOfType,
  useDocumentLinkProps,
  useDocumentsOfType,
} from "@powerhousedao/reactor-browser";
import { createFileRoute } from "@tanstack/react-router";
import { ProductionLedger } from "document-models/production-ledger";

export const Route = createFileRoute("/_app/ledgers")({
  loader: () => loadDocumentsOfType(ProductionLedger, { limit: 20 }),
  component: Ledgers,
});

function Ledgers() {
  const { documents, hasNextPage, loadNextPage } = useDocumentsOfType(
    ProductionLedger,
    { limit: 20 },
  );
  return (
    <ul>
      {documents.map((ledger) => (
        <LedgerRow key={ledger.header.id} id={ledger.header.id} name={ledger.header.name} />
      ))}
      {hasNextPage && <button onClick={loadNextPage}>More</button>}
    </ul>
  );
}

function LedgerRow({ id, name }: { id: string; name: string }) {
  // Undefined until a loaded drive lists the document.
  const link = useDocumentLinkProps(id);
  return <li>{link ? <a {...link}>{name}</a> : name}</li>;
}
```

## What the list holds

- `limit` is the page size, 25 by default. `loadNextPage()` appends the next page. `hasNextPage` and `isLoadingNextPage` report where the list is.
- The order is the reactor's. A local reactor returns the documents grouped by drive. Sort them on the page when the order matters.
- The hook checks each document against the model's schema. Documents that fail it, for example documents written by another version of the model, are in `invalid`, not in `documents`.
- The list follows documents as they are created and deleted, and each document updates as it changes.
- With a local reactor, the list holds what the browser has synced so far.
- The hook suspends until its first page loads. Without the loader, put a `<Suspense>` boundary around the component or give the route a `pendingComponent`.

## Link to a document and create one

- `useDocumentLinkProps(id)` returns the props of an `<a>` that opens the document in the drive that lists it. It returns `undefined` until a loaded drive lists the document.
- `useDocumentTarget(id)` returns the document's `{ driveSlug, nodeSlug }`, for `useLinkProps` or `openTarget`.
- To create a document from your page, call `addDocument(driveId, name, documentType)` from `@powerhousedao/reactor-browser`. Then open it with `useDocumentLinkProps(id)` or its node slug.
- To let the user pick the drive, open the `createDocument` modal instead. See [Open and restyle modals](07-modals.md).
