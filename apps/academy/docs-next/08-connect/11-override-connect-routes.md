---
title: Override Connect's routes
description: Replace Connect's home page, drive page, open document view, settings page or 404 page with a route file in `hosts/connect/routes/`, build on the home page's parts, and set loading, not-found and error views. Read it to change a page Connect owns.
---

# Override Connect's routes

Every page Connect shows is a file route in `node_modules/@powerhousedao/connect/src/routes/`. A project file at the same path in `hosts/connect/routes/` replaces Connect's file.

## Override a route

Each of Connect's route files exports `options`: everything but the component, which is the loader, search params, pending view, and title. Every route option key is present, typed `undefined` where the route doesn't set it. An override spreads `options` and sets its own `component`:

```tsx
// hosts/connect/routes/_app/d/$driveSlug.tsx
import { useDriveRouteData } from "@powerhousedao/connect/layout";
import { options } from "@powerhousedao/connect/routes/_app/d/$driveSlug";
import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/d/$driveSlug")({
  ...options,
  component: InventoryDrive,
});

function InventoryDrive() {
  const { drive, folder, documentId } = useDriveRouteData();
  if (!drive) return null;
  // The node route renders the open document in the outlet.
  if (documentId) return <Outlet />;
  return <p>{folder?.name ?? drive.header.name}</p>;
}
```

| Path | File | What it renders |
| --- | --- | --- |
| Every page | `__root.tsx` | The page, the title, and the loading shell. You can't override it. |
| The layout | `_app.tsx` | The sidebar beside the content. A project's `_app.tsx` replaces it. See [Change the layout and the loading screen](06-change-the-layout.md). |
| `/` | `_app/index.tsx` | Home: the drives. |
| `/d/$driveSlug` | `_app/d/$driveSlug.tsx` | The drive: its drive app, or the sign-in gate, around the node route. |
| `/d/$driveSlug/{-$nodeSlug}` | `_app/d/$driveSlug/{-$nodeSlug}.tsx` | The open document: its editor, or its revision history with `?history`. Nothing on a folder. |
| `/settings` | `_app/settings.tsx` | The settings page around the shown tab. |
| `/settings/<tab>` | `_app/settings/<tab>.tsx` | One settings tab. See [Add a page to Connect](02-add-a-page.md) for the generic plugin's tabs. |
| Unknown paths | `_app/$.tsx` | The 404 page. |

- Don't call `options.loader` yourself. A loader can be an object with a `handler`.
- `useDriveRouteData()` returns the open `drive`, `folder` and `documentId` from the drive routes' loaders, and updates as they change.
- Connect's routes under an overridden one stay. The node route renders in an overridden drive route's `<Outlet />`, and the tabs render in an overridden settings page's.
- Drive apps and editors come from packages, not routes. Override a route only to change Connect around them.
- Without the generic plugin, each of Connect's files shows core's view: a header, an index of drives, a directory listing, a JSON view. An override shows the same view either way.
- To hide a route, override it with a `beforeLoad` that throws `notFound()` or `redirect()`.
- `ph build` and Vetra Studio warn about an override that doesn't import its route's `options`, because what Connect sets on the route is dropped.
- An override stays in this project. `ph build` doesn't offer it to other Connects, so it may import `@powerhousedao/connect`.

## Build on the home page

The home page uses parts that `@powerhousedao/connect/generic` exports, so a custom home keeps Connect's drive cards and adds its own. This one adds a card that opens the `/status` page from [Add a page to Connect](02-add-a-page.md):

```tsx
// hosts/connect/routes/_app/index.tsx
import {
  ConnectHomeScreen,
  HomeAddDriveItem,
  HomeDriveItem,
  useVisibleDrives,
} from "@powerhousedao/connect/generic";
import { options } from "@powerhousedao/connect/routes/_app/index";
import { HomeScreenItem } from "@powerhousedao/design-system/connect";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/")({
  ...options,
  component: InventoryHome,
});

function StatusCard() {
  const navigate = useNavigate();
  return (
    <HomeScreenItem
      title="Status"
      description="Drives in this Connect"
      onClick={() => void navigate({ to: "/status" })}
    />
  );
}

function InventoryHome() {
  const drives = useVisibleDrives();
  return (
    <ConnectHomeScreen>
      <StatusCard />
      {drives?.map((drive) => (
        <HomeDriveItem key={drive.header.id} drive={drive} />
      ))}
      <HomeAddDriveItem />
    </ConnectHomeScreen>
  );
}
```

- `ConnectHomeScreen` is the grid on the background that `connect.home.background` sets.
- `useVisibleDrives()` returns `useDrives()` without the drives the user dismissed from the sign-in gate in this session.
- `HomeAddDriveItem` renders nothing where adding drives is turned off.
- `HomeScreenItem` from `@powerhousedao/design-system/connect` is the card the drives use. It takes `title`, `description`, an `icon` element, and `href` or `onClick`.

## Set loading, not-found and error views

Connect uses the router's own states: a route's `pendingComponent`, `notFoundComponent` and `errorComponent`. They work on any route. Set them on your own routes, or on your overrides of Connect's routes. The loading screen is in [Change the layout and the loading screen](06-change-the-layout.md).

### Show a view while a route loads

A route whose loader takes longer than its `pendingMs` shows its `pendingComponent`. Connect's drive routes show a **Loading drive…** note on a cold start and keep the open view on later navigations. An override can set its own:

```tsx
export const Route = createFileRoute("/_app/d/$driveSlug")({
  ...options,
  pendingComponent: DriveSkeleton,
  component: InventoryDrive,
});
```

### Change the not-found view

| Case | Where to change it |
| --- | --- |
| A path no route serves | Override `_app/$.tsx` and spread its `options`. It renders inside the layout, titled `Not found · <app>`, and the URL stays as typed. Its loader waits up to 10 seconds for packages' routes still loading, so a deep link to a package's page shows the loading state, not this page. |
| A drive that isn't listed once drives arrive | `notFoundComponent` on an override of `_app/d/$driveSlug.tsx`. `isDriveNotFound(data)` returns the slug. |
| A project route's own `notFound()` | That route's `notFoundComponent`. |
| Anything else | Connect's 404 page. |

```tsx
// hosts/connect/routes/_app/d/$driveSlug.tsx
import { isDriveNotFound } from "@powerhousedao/connect/router";
import { options } from "@powerhousedao/connect/routes/_app/d/$driveSlug";
import { createFileRoute, type NotFoundRouteProps } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/d/$driveSlug")({
  ...options,
  component: InventoryDrive,
  notFoundComponent: ({ data }: NotFoundRouteProps) =>
    isDriveNotFound(data) ? <p>No drive {data.driveSlug}.</p> : <p>Not found.</p>,
});
```

A project route whose loader throws `notFound()`, as the loader in [Load data and navigate in a route](03-load-data-and-navigate.md) does, shows its own `notFoundComponent`, such as `() => <p className="p-6">No such document.</p>`.

### Change the error view

A loader or render error shows the route's `errorComponent`, else Connect's error view with the generic plugin, else core's. It receives `{ error, reset }`. `error` is `unknown`, because anything can be thrown, and `reset()` retries the route. Connect reports the error to Sentry when Sentry is configured.

```tsx
export const Route = createFileRoute("/_app/reports")({
  loader: loadReports,
  errorComponent: ({ error, reset }) => (
    <div role="alert">
      <p>{error instanceof Error ? error.message : "Something went wrong"}</p>
      <button onClick={reset}>Try again</button>
    </div>
  ),
  component: Reports,
});
```
