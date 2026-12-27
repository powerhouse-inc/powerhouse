---
title: Change the layout and the loading screen
description: Replace Connect's sidebar or layout with `hosts/connect/routes/_app.tsx`, build a layout from Connect's parts, and change the loading screen. Read it to change the sidebar, add a header bar, or restyle the loading screen.
---

# Change the layout and the loading screen

A project's `hosts/connect/routes/_app.tsx` replaces Connect's `_app` layout. Connect's routes and the project's `_app/` routes render inside it. The layout is also the loading screen that `ph connect build` prerenders.

## Add items to Connect's sidebar

To keep Connect's layout, render `AppLayout` from `@powerhousedao/connect/generic`:

- `header` and `footer` add a bar at the top or bottom of the page.
- `sidebar` replaces the sidebar. Pass `ConnectSidebar`, Connect's sidebar, to keep it. Its `extraItems` go after the drives and the nav links.

```tsx
// hosts/connect/routes/_app.tsx
import {
  AppLayout,
  ConnectSidebar,
  SidebarItem,
  useSidebarMode,
} from "@powerhousedao/connect/generic";
import { options } from "@powerhousedao/connect/routes/_app";
import { isPlainClick } from "@powerhousedao/reactor-browser";
import { createFileRoute, useRouter } from "@tanstack/react-router";

export const Route = createFileRoute("/_app")({
  // Empty today. Spread it, so an option Connect adds later is kept.
  ...options,
  component: Layout,
});

function Layout() {
  const router = useRouter();
  // AppLayout handles "hidden". A sidebar you pass handles "collapsed" itself.
  const collapsed = useSidebarMode() === "collapsed";
  return (
    <AppLayout
      sidebar={
        <ConnectSidebar
          collapsed={collapsed}
          extraItems={
            <>
              <SidebarItem title="Docs" href="https://docs.example.com" />
              <SidebarItem
                title="Focus"
                href={router.buildLocation({ to: "/focus" }).publicHref}
                onClick={(event) => {
                  if (!isPlainClick(event)) return;
                  event.preventDefault();
                  void router.navigate({ to: "/focus" });
                }}
              />
            </>
          }
        />
      }
    />
  );
}
```

- The sidebar shows icons only. `title` is the item's tooltip and accessible name. `description` shows in the tooltip under it. An item without an `icon` shows the first letter of its title.
- On a phone, `AppLayout` shows `ConnectSidebar` as a bar at the bottom of every page: the logo, the items, and the account menu. An app that needs the room can hide `[data-connect-sidebar]` for as long as it has another way back to it. A person can choose a row at the top instead, in **Settings > Appearance**. A sidebar of your own keeps the place its markup gives it.
- A plain `href` loads all of Connect again, so use it for external links only. For a link inside Connect, navigate through the router, as the **Focus** item does, or render the router's `Link`. `isPlainClick` leaves modified clicks, such as a new tab, to the browser.

## Build your own layout

`@powerhousedao/connect/layout` exports core's parts. `@powerhousedao/connect/generic` exports the generic plugin's parts and everything in `/layout`. A layout that imports only from `/layout` doesn't load the generic plugin's UI.

| Export | From | What it is |
| --- | --- | --- |
| `AppLayout` | `/generic` | Connect's layout. `sidebar`, `header` and `footer` replace or add parts. |
| `ConnectSidebar` | `/generic` | Connect's sidebar, with `extraItems` and `collapsed`. |
| `SidebarDriveItems` | `/generic` | The drive items and the add-drive item. |
| `SidebarNavItems` | `/generic` | The `staticData.nav` items. |
| `SidebarItem` | `/layout` | One sidebar item: `title`, `icon`, `description`, and `href` or `onClick`. `icon` is an element, unlike the component that `staticData.nav` takes. |
| `useNavRoutes()` | `/layout` | The `staticData.nav` routes, sorted: `{ label, icon, order, routeId, to }`. |
| `useSidebarMode()` | `/layout` | The current route's `staticData.sidebar`. |
| `useConnectChrome()` | `/layout` | `{ embedded, sidebarHidden, sidebarCollapsed }` for the matched route. |
| `ContentOutlet` | `/layout` | The matched route, in the container whose scroll Connect resets on new pages and restores on Back and Forward. |

A layout renders `<ContentOutlet />` for the matched route. A plain `<Outlet />` works too, without the scroll handling. This layout replaces the sidebar with a top bar:

```tsx
// hosts/connect/routes/_app.tsx
import {
  ContentOutlet,
  useNavRoutes,
  useSidebarMode,
} from "@powerhousedao/connect/layout";
import { makeDriveSlug, useDrives, useLinkProps } from "@powerhousedao/reactor-browser";
import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_app")({
  component: TopNavLayout,
});

function TopNavLayout() {
  const drives = useDrives();
  const navRoutes = useNavRoutes();
  const settings = useLinkProps({ settings: true });
  const hidden = useSidebarMode() === "hidden";
  return (
    <div className="flex h-full flex-col">
      {!hidden && (
        <nav className="flex gap-2 border-b px-4 py-2">
          <Link to="/" activeOptions={{ exact: true }}>Home</Link>
          {drives?.map((drive) => (
            <Link
              key={drive.header.id}
              to="/d/$driveSlug/{-$nodeSlug}"
              params={{ driveSlug: makeDriveSlug(drive) }}
            >
              {drive.header.name}
            </Link>
          ))}
          {navRoutes.map((item) => (
            // `to` is a plain string: the routes are known at runtime only.
            <Link key={item.routeId} to={item.to as never}>
              {item.label}
            </Link>
          ))}
          <a {...settings} className="ml-auto">Settings</a>
        </nav>
      )}
      <main className="relative min-h-0 flex-1">
        <ContentOutlet />
      </main>
    </div>
  );
}
```

- `Link` sets `aria-current="page"` and the `active` class on the current route, for styling.
- `AppLayout` handles `staticData.sidebar` and embedded mode. A layout of your own handles both itself.

## Change the loading screen

`ph connect build` renders the project's routes at `/` and inlines the result into `index.html`, so the page shows the layout before any JavaScript runs. In that render, the layout's content area shows the `_app` route's `pendingComponent` in place of the page:

```tsx
// hosts/connect/routes/_app.tsx
export const Route = createFileRoute("/_app")({
  component: Layout,
  // The loading screen's content, and the layout's own pending view at runtime.
  pendingComponent: () => <div role="status" className="m-auto">Loading...</div>,
});
```

- Without a `pendingComponent` on `_app`, the loading screen shows core's spinner.
- The render runs at build time, in Node, with no drives. Components on the path to `/` must not use `window` while they render. During the render, `useDrives()` returns `undefined`, so show nothing for data that isn't there yet.
- Vetra Studio also renders the screen at start and when a route changes. When the render fails, Vetra Studio shows the error over the page and in its log, because `ph connect build` fails on it.
- On a deep link the screen is the same, with no item marked current. The page appears once Connect routes.
- Tailwind builds the screen's inline CSS from the project's `style.css` and the host's style sheet, for the classes in the screen's markup only, without third-party CSS. The full style sheet loads without blocking the first paint.
- `staticData.nav` items are links the layout renders, so they appear on the loading screen. Drives arrive later, so render the drive items after the static items to avoid a layout shift.
- Connect's own loading image is `connect.branding.loader`. See [Theme and brand Connect](08-styles-and-branding.md).
