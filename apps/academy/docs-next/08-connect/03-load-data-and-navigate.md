---
title: Load data and navigate in a route
description: Load data in a route's `loader`, read the open drive and document, type search params with `validateSearch`, and link with the router or by target. Read it when a Connect page needs data, search params, or links.
---

# Load data and navigate in a route

A route's `loader` runs before the route renders and on every navigation to it. Its data is a snapshot. For data that changes, call the `@powerhousedao/reactor-browser` hooks in the component.

## Load data in a loader

The loader's `context` is Connect's router context, `ConnectRouterContext`:

| Field | What it holds |
| --- | --- |
| `store` | Connect's state: `drives`, `reactorClient`, `documentCache` and the rest of `PHGlobal`. |
| `arrivals` | Whether drives are still arriving, for example right after boot: `isPending()`, `isDrivePending(driveId)`, `subscribe`. |
| `appName` | `connect.branding.appName`, when set. |
| `shell` | `true` while `ph connect build` renders the loading screen. A layout then shows its `pendingComponent`. |

This loader reads a document through the reactor client:

```tsx
// hosts/connect/routes/_app/documents/$documentId.tsx
import { createFileRoute, notFound } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/documents/$documentId")({
  loader: async ({ context, params, abortController }) => {
    const client = context.store.reactorClient;
    if (!client) throw new Error("The reactor is not ready");
    try {
      const document = await client.get(
        params.documentId,
        undefined,
        abortController.signal,
      );
      return { name: document.header.name, type: document.header.documentType };
    } catch {
      throw notFound();
    }
  },
  component: DocumentSummary,
});

function DocumentSummary() {
  const { name, type } = Route.useLoaderData();
  return <p className="p-6">{name} is a {type}</p>;
}
```

- Connect starts the reactor before it renders the router, so `reactorClient` is set. The check satisfies the type.
- For live data, read it in the component with `useDrives`, `useDocument` or `useDocumentById`.
- `store.drives` holds the drives that have arrived. On a deep link to a remote drive, it can miss drives while `arrivals.isPending()` is `true`.
- `useDocument`, `useDocumentById`, `useDocumentsByIds`, and `useDocumentsOfType` suspend until their documents load. Put a `<Suspense>` boundary around the component that calls them, or give the route a `pendingComponent`. Otherwise the nearest ancestor boundary shows its fallback, which can be the whole layout.

To list every document of one type, see [List documents of one type across drives](04-list-documents-of-a-type.md).

## Read the open drive and document

A component under the drive route reads the open drive, folder and document id with `useDriveRouteData()`, from `@powerhousedao/connect/layout`. Routes a package offers import it from `@powerhousedao/connect-core/router`.

```tsx
const { drive, folder, documentId } = useDriveRouteData();
```

`useDriveRouteIds()`, from `@powerhousedao/connect/router`, returns the ids alone. A route that a package offers imports it from `@powerhousedao/connect-core/router`. Connect also writes the route's ids to `store.selectedDriveId` and `store.selectedNodeId`, for code outside a route, such as a sidebar widget.

## Type the search params

Connect parses every query param as a string. A route types its own params with `validateSearch`, and reruns its loader when they change with `loaderDeps`:

```tsx
// hosts/connect/routes/_app/inventory.tsx
import { makeDriveSlug } from "@powerhousedao/reactor-browser";
import { createFileRoute, Link } from "@tanstack/react-router";

type Sort = "name" | "size";

export const Route = createFileRoute("/_app/inventory")({
  validateSearch: (search: Record<string, unknown>): { sort: Sort } => ({
    sort: search.sort === "size" ? "size" : "name",
  }),
  loaderDeps: ({ search }) => ({ sort: search.sort }),
  loader: ({ context, deps }) => {
    const drives = (context.store.drives ?? []).map((drive) => ({
      slug: makeDriveSlug(drive),
      name: drive.header.name,
      size: drive.state.global.nodes.length,
    }));
    drives.sort((a, b) =>
      deps.sort === "size" ? b.size - a.size : a.name.localeCompare(b.name),
    );
    return { drives };
  },
  component: Inventory,
});

function Inventory() {
  const { drives } = Route.useLoaderData();
  const { sort } = Route.useSearch();
  return (
    <div className="flex flex-col gap-2 p-6">
      <Link to="/inventory" search={{ sort: sort === "name" ? "size" : "name" }}>
        Sort by {sort === "name" ? "size" : "name"}
      </Link>
      <ul>
        {drives.map((drive) => (
          <li key={drive.slug}>
            <Link to="/d/$driveSlug/{-$nodeSlug}" params={{ driveSlug: drive.slug }}>
              {drive.name} ({drive.size})
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- `Route.useSearch()` also returns every other param in the URL, typed `string | undefined`.
- To change a param in place, call `useNavigate({ from: Route.fullPath })`, then `navigate({ search: (prev) => ({ ...prev, sort: "size" }), replace: true })`. In an event handler, call it as `() => void navigate(...)`.
- The router drops a route's own params when the user navigates to another route. To keep one, pass it in the link's `search`.
- These global params survive every navigation: `driveUrl`, `theme`, `embed`, `LOG_LEVEL`, `reactorWorker` and every `FEATURE_*` flag. `GLOBAL_SEARCH_PARAMS` in `@powerhousedao/reactor-browser` lists them.
- The router writes non-string values with `JSON.stringify`, so `2` becomes `?page=2` and reads back as `"2"`.

## Link with the router

In a project route, link with the router's `Link`, `useNavigate` or `useLinkProps` from `@tanstack/react-router`. They are typed with the project's routes and Connect's. A plain `href` reloads all of Connect, so keep it for external links.

- A drive's URL slug is `makeDriveSlug(drive)`: its `header.slug` when it has one, else its id, written `<name>-<id>` when the id is opaque.
- A node's URL slug is `makeNodeSlug(node)`, `<name>-<id>`, not the bare document id.

## Link without knowing the routes

Packages, drive apps and editors don't know the project's routes, and may run outside Connect. `@powerhousedao/reactor-browser` navigates by target instead of by path, through the host's navigation: Connect's router in Connect, `window.history` elsewhere.

| Target | Opens |
| --- | --- |
| `{ driveSlug, nodeSlug? }` (`PHDriveTarget`) | A drive, or a node in it. |
| `{ settings: "<tab>" }` or `{ settings: true }` (`PHSettingsTarget`) | A settings tab, or the first tab. |
| `undefined` | Home. |

```tsx
import { openTarget, useLinkProps } from "@powerhousedao/reactor-browser";

export function OpenInvoice(props: { driveSlug: string; nodeSlug: string }) {
  const link = useLinkProps({ driveSlug: props.driveSlug, nodeSlug: props.nodeSlug });
  return <a {...link}>Open invoice</a>;
}

export function SettingsButton() {
  return (
    <button onClick={() => openTarget({ settings: "inventory" })}>
      Inventory settings
    </button>
  );
}
```

- `useLinkProps(target)` from `@powerhousedao/reactor-browser` returns `href`, `onClick`, `aria-current` and preload handlers for an `<a>`. A plain click navigates without loading the page again. A modified click opens a new tab, as for any link.
- `openTarget(target)` and `store.navigation.open(target)` navigate from code.
- `useSearchParams()` returns the current page's query params. `useSetSearchParams()` returns a setter. An object merges into the params, an `undefined` value removes a key, and a function returns the full set.
- `showPHModal({ type: "settings" })` is deprecated. In Connect it opens `/settings`.

How an editor reads and changes its document is in [Read and change the document](../04-editors/02-read-and-change-the-document.md).
