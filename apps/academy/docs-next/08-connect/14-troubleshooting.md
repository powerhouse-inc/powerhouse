---
title: Troubleshoot Connect customizations
description: Check a Connect change, fix route type errors, match a symptom to its cause, and upgrade an older project's routes and styles with `ph migrate`. Read it when a Connect route, style or setting doesn't do what you expect.
---

# Troubleshoot Connect customizations

Most Connect problems are a stale route tree, a link that bypasses the router, or a style in the wrong style sheet.

## Check a change

1. Run `ph vetra` and open the route's URL at the `connectUrl` in `.ph/vetra-runtime.json`. Vetra Studio picks up a new routes folder without a restart. When `powerhouse.config.json` changes, it restarts itself and the open tab reloads. It shows a loading screen that fails to render over the page and in its log.
2. Run `ph build`. It generates `.ph/connect-routes.gen.ts` and type-checks the project, routes included. On type errors it stops when it can't ask, and asks in a terminal whether to build anyway. `ph build --ignore-type-errors` builds without asking.
3. When the layout or `_app`'s `pendingComponent` changed, run `ph connect build`. It prerenders the loading screen and fails on code that touches `window` while it renders.

## Fix route types

`.ph/connect-routes.gen.ts` is the route tree of Connect's routes and the project's. It registers the router's type, so `createFileRoute` ids, `Link`, `useNavigate`, loader data and search params are typed.

- `ph build`, `ph connect build`, `ph connect studio`, `ph vetra`, `npm run tsc`, `npm run lint` and `ph generate connect-routes` write it. Vetra Studio rewrites it as route files change.
- The project's `tsconfig.json` includes `.ph/connect-routes.gen.ts`. Its `paths` map `@powerhousedao/connect-core/route-tree` and `@powerhousedao/connect/route-tree` to `["./.ph/connect-routes.gen.ts"]`. `ph init` writes both. In an older project, add them and remove `.ph` from `exclude`, or run `ph migrate`.
- Until the tree is generated, both paths resolve to core's own tree, and project routes show unknown route ids.
- Core's router types read `@powerhousedao/connect-core/route-tree`. Without that entry, they type against core's routes only, even when the `@powerhousedao/connect/route-tree` entry is there.
- The routes and Connect share one router, whose types come from the project's `@tanstack/react-router`. Keep the version `ph init` or `ph migrate` set.

## Match a symptom to its cause

| Symptom | Cause and fix |
| --- | --- |
| `Connect could not mount the routes in hosts/connect/routes/` | A route outside `_app/` has the URL of one of Connect's routes, or two project files have one path. The message names the files. |
| `TS2883: The inferred type of 'Route' cannot be named without a reference to 'ConnectRouterContext'` | The route tree isn't generated yet. Run `ph build`, or start Vetra Studio, once. |
| `createFileRoute("/_app/x")` is a type error | The tree isn't generated yet, or `tsconfig.json` lacks the `route-tree` paths. See [Fix route types](#fix-route-types). |
| A sidebar link reloads all of Connect | The link is a plain `href`. Navigate through the router. See [Change the layout and the loading screen](06-change-the-layout.md). |
| A `staticData.nav` route is missing from the sidebar | Its path has a param, or a layout you wrote doesn't render `SidebarNavItems` or `useNavRoutes()`. |
| A route's search param is gone after a navigation | Only the global params survive a navigation. Pass the param in the link's `search`. |
| A loader sees no drive on a deep link | The drive hasn't arrived yet. Check `context.arrivals`. See [Load data and navigate in a route](03-load-data-and-navigate.md). |
| An override loses its loader, title, or search params | It doesn't spread `options` from `@powerhousedao/connect/routes/<path>`. See [Override Connect's routes](11-override-connect-routes.md). |
| A class has no effect, such as `pl-7` next to `px-3` | `style.css` imports a second Tailwind build, such as `@powerhousedao/connect/style.css`. Import `@powerhousedao/connect/tailwind.css` instead, or run `ph migrate`. |
| A package's `dist/style.css` is hundreds of KB, or a host's `@theme` values revert once the package loads | The package was built before packages left Connect's CSS out, so its style sheet is a full Tailwind build. Rebuild it with `ph build` and publish it. |
| A package's token or rule works in its own Connect and not in another | It is in `hosts/connect/style.css`, which `ph build` leaves out. Move what the package's editors and routes need to `style.css`. |
| A host's token override doesn't reach a package's classes | The page emits only the tokens its own classes use. Override the token in `@theme static` in the host's style sheet. |
| Installing a package changes Connect's theme | The package's `style.css` sets Connect's tokens or global rules, which ship in its style sheet. Move them to its `hosts/connect/style.css`. `ph migrate` moves Connect's token overrides, or warns about what it can't move. |
| `ph build` fails: `./theme.css` is not exported from `@powerhousedao/connect` | The project's `@powerhousedao/connect` is older than `ph-cli`. Update it to the same version. |
| A config key has no effect | Its plugin isn't in the host's `runner.plugins`. `ph run` warns about it. See [Hosts and Connect plugins](12-hosts-and-plugins.md). |
| You want to see the route tree, the matches, and loader state | Vetra Studio shows TanStack's router devtools with `?devtools=1` in the URL, or after `localStorage.setItem("ph:router-devtools", "1")`. They are off by default and never in a build. |

## Upgrade an older project

`ph migrate` updates a project's Connect files:

- `style.css` imports `@powerhousedao/connect/tailwind.css` in place of `@powerhousedao/design-system/theme.css` and `@powerhousedao/connect/style.css`. The project's own rules and its other `node_modules` CSS imports stay.
- `style.css` loses the old template's empty `@theme` block. An old `@layer` line becomes the current order: `@layer properties, theme, base, components, external-packages, utilities;`.
- `style.css` drops the `@import` lines of local packages' builds that `ph install --local` added. Connect loads a local package's style sheet with its code.
- `tsconfig.json` includes `.ph/connect-routes.gen.ts`.
- It creates `hosts/connect/style.css`. Connect's token overrides in `style.css`, such as `--primary` on `:root` and `.dark`, move there when the host's file is new or still the empty template. Connect's theme tokens move, the `--ph-core-*` ones it sets included, only from top-level rules whose selectors are all `:root`, `html`, `:host`, `.dark`, or `[data-theme]` selectors. Otherwise `ph migrate` warns and names each rule and token to move by hand. It also warns about `html` and `body` rules, which ship with the package. `ph migrate` creates no other host's style sheet. Create another host's style sheet by hand.
- `powerhouse.config.json` loses a `connect.instance` block equal to the old scaffold's, `{ "namespace": null, "reactorWorker": false, "multiReactor": false }`.
- `package.json` gets `@tanstack/react-router` and `@powerhousedao/connect-core` as peer and dev dependencies.

Rebuild and republish packages with `ph build`, so the Connects that load them keep one Tailwind build per page.

Fix these by hand:

- A Tailwind host that imported `@powerhousedao/connect-core/theme.css` for core's classes imports `@powerhousedao/connect-core/tailwind.css`. `theme.css` holds core's tokens only.
- `PHModal` has no `missingPackage` modal.
- `PHGlobal` has no `revisionHistoryVisible`. `useRevisionHistoryVisible`, `showRevisionHistory` and `hideRevisionHistory` work as before.
- `EditorModule`'s type parameters are `<TDocument, TAction, TProps>`. A module typed `EditorModule<{ ...props }>` moves its props to the third parameter.
- An editor component typed with only its own optional props fails to type-check as an `EditorModule`'s `Component`. Give it at least one prop that hosts pass, such as `documentId`, `context` or `displayToolbar` from `HostedEditorProps`, or type it with `EditorProps`.
- Code that renders an `EditorModule`'s `Component` passes `document` and `dispatch` and wraps it in `EditorDocumentProvider`. See [Render an editor or a drive app in a route](05-render-an-editor-in-a-route.md). An editor that reads its document from props needs a Connect that passes them. Older Connects pass neither prop.
- `RouteSelection`, `createScopedPHStore` and `isScopedPHStore`, from 6.2.3 dev prereleases, are gone. Drive apps read the route through `DriveProvider` and editors through `EditorDocumentProvider`.
- `AppLayout`, `ConnectSidebar`, `SidebarDriveItems`, `SidebarNavItems` and `OpenDocument` import from `@powerhousedao/connect/generic`, not `/layout`.
- `@powerhousedao/connect/route-views` exports `ConnectRoot` only. `Home` and its parts, `DriveLayout`, `NodeView`, `DrivePending` and `SettingsPage` import from `/generic`.
- `generic()`, `genericActive`, `IfPlugin` and `useIsPluginActive` are gone. A plugin's `ui()` provides its views.
- The generic plugin's settings tabs have no route files, so `@powerhousedao/connect/routes/_app/settings/<tab>` doesn't exist for them. See [Add a page to Connect](02-add-a-page.md) for the override. Links to these tabs are untyped, so use `useLinkProps({ settings: "<tab>" })` from `@powerhousedao/reactor-browser`.
