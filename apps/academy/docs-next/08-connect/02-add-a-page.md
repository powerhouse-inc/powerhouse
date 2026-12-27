---
title: Add a page to Connect
description: Add a route file in `hosts/connect/routes/`, list it in the sidebar, hide the sidebar on it, add a settings tab, and set the page title. Read it to add a page, a sidebar link, or a settings tab to Connect.
---

# Add a page to Connect

A route file in `hosts/connect/routes/` adds a page to Connect. The route's `staticData` and `head` options list it in the sidebar, make it a settings tab, change the sidebar on it, and set its title.

## Add a page inside Connect's layout

1. Create a file in `hosts/connect/routes/_app/`. Its route id starts with `/_app`:

   ```tsx
   // hosts/connect/routes/_app/inventory.tsx
   import { useDrives } from "@powerhousedao/reactor-browser";
   import { createFileRoute } from "@tanstack/react-router";

   export const Route = createFileRoute("/_app/inventory")({
     component: Inventory,
   });

   function Inventory() {
     const drives = useDrives();
     return <div className="p-6">{drives?.length ?? 0} drives</div>;
   }
   ```

2. Run `ph vetra`.
3. Open `/inventory` at the `connectUrl` in `.ph/vetra-runtime.json`. Vetra Studio picks up a new routes folder without a restart.

## Add a full page

A file outside `_app/` renders without Connect's layout:

```tsx
// hosts/connect/routes/status.tsx
import { useDrives } from "@powerhousedao/reactor-browser";
import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/status")({
  component: Status,
});

function Status() {
  const drives = useDrives();
  return (
    <div className="p-6">
      <h1>{drives?.length ?? 0} drives</h1>
      <Link to="/">Back to Connect</Link>
    </div>
  );
}
```

## Route file rules

- Connect reads project routes from `hosts/connect/routes/` only. A host can name another folder. See [Hosts and Connect plugins](12-hosts-and-plugins.md).
- The id in `createFileRoute("...")` matches the file's path. While Vetra Studio runs, the router's watcher rewrites a wrong id in the file. Without Vetra Studio, `tsc` reports it.
- Connect's own routes are `/`, `/d/$driveSlug/{-$nodeSlug}`, `/settings` with its tabs, and the catch-all `$`. A file in `_app/` at one of those paths overrides Connect's route. See [Override Connect's routes](11-override-connect-routes.md).
- A route outside `_app/` at a URL Connect serves, such as `settings.tsx`, fails the build. The error names both files.
- Files and folders whose names start with `-` are not routes. Put shared components there.
- A route group, `(name)/`, organizes files. It adds nothing to the URL.
- The build splits each route into its own chunk.
- Navigate with the router's `Link`, `useNavigate` or `useLinkProps`. A plain `href` reloads all of Connect.

## Add a sidebar link

To list a route in `_app/` in the sidebar, give it `staticData.nav`:

```tsx
// hosts/connect/routes/_app/inventory.tsx
export const Route = createFileRoute("/_app/inventory")({
  staticData: { nav: { label: "Inventory", order: 10 } },
  component: Inventory,
});
```

- Links come after the drives, sorted by `order`, then by `label`.
- `icon` is optional. It is a component that takes `size` and `className`. Without one, the link shows the first letter of the label.
- The sidebar doesn't list a route with a path param, such as `$id`, because it can't fill in the param. `ph build` and Vetra Studio warn about a `nav` on such a route.

## Hide or collapse the sidebar on a page

`staticData.sidebar` changes the sidebar on a route and its children. `"hidden"` drops the sidebar. `"collapsed"` keeps only its header and footer.

```tsx
// hosts/connect/routes/_app/focus.tsx
export const Route = createFileRoute("/_app/focus")({
  staticData: { sidebar: "hidden" },
  component: () => <div className="p-6">No sidebar here.</div>,
});
```

The deepest matched route that sets `sidebar` decides. Embedded mode, `?embed=1`, always hides the sidebar.

## Add a settings tab

The settings page is `/settings`, with one child route per tab. To add a tab, create a file in `_app/settings/` with `staticData.settings`:

```tsx
// hosts/connect/routes/_app/settings/inventory.tsx
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/inventory")({
  staticData: {
    settings: {
      label: "Inventory",
      // Connect's own tabs use multiples of 10, from 0 to 90.
      order: 50,
      // Optional. While it returns false, Connect hides the tab and redirects its URL to the first tab.
      enabled: (context) => !!context.store.drives?.length,
    },
  },
  component: () => <div>Inventory settings</div>,
});
```

- `icon`, a component that takes `size`, and `destructive` are optional.
- `group` is `you`, `workspace` or `developer`, the heading the tab is listed under. Without one it is listed under Workspace.
- The page title becomes `Settings · Inventory · <app>`. The tab needs no `head`.

## Replace one of Connect's settings tabs

The generic plugin adds the tabs **Account**, **Drives**, **Packages**, **AI Assistant**, **Diagnostics**, **Storage**, and **About**, at the paths `account`, `drives`, `package-manager`, `ai-assistant`, `diagnostics`, `storage`, and `about`. It fills core's **Appearance** tab, at `appearance`, with the theme and the home page's tiles: each person picks the drive icon size and whether a drive's app shows under its name, kept in their browser. It hides core's **Packages** tab. Without the generic plugin, Connect lists core's tabs.

To replace a generic tab, create a file at its path and spread the tab's options from `genericSettingsTabs`, so the tab keeps its label, icon and order:

```tsx
// hosts/connect/routes/_app/settings/about.tsx
import { genericSettingsTabs } from "@powerhousedao/connect/generic";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/about")({
  ...genericSettingsTabs.about,
  component: () => <div>About this workspace</div>,
});
```

A tab file without `genericSettingsTabs` isn't listed, and `ph build` and Vetra Studio warn about it. Like an override of Connect's routes, the file stays in this project. `ph build` doesn't offer it to other Connects, so it may import `@powerhousedao/connect`.

**Appearance** is core's tab, so a file at `appearance` spreads core's options instead. They carry its label and order, and no icon:

```tsx
// hosts/connect/routes/_app/settings/appearance.tsx
import { options } from "@powerhousedao/connect/routes/_app/settings/appearance";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/appearance")({
  ...options,
  component: () => <div>Workspace appearance</div>,
});
```

## Set the page title

A route sets the document title with `head`. Connect's titles end with its name, `connect.branding.appName`:

```tsx
export const Route = createFileRoute("/_app/inventory")({
  head: ({ match }) => ({
    meta: [{ title: `Inventory · ${match.context.appName ?? "Connect"}` }],
  }),
  component: Inventory,
});
```

- The deepest route with a title wins. A route without one keeps Connect's title, which is `appName`.
- `head` also receives `loaderData`, for a title such as `` `${loaderData?.name} · ${appName}` ``.
- Connect's own titles are `<node> · <drive> · <app>`, `Settings · <tab> · <app>` and `Not found · <app>`.
