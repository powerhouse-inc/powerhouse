---
title: How Connect is customized
description: What a project can change in Connect, where each change lives, and how route files in `hosts/connect/routes/` join Connect's router. Read it first to find the page for a change to Connect.
---

# How Connect is customized

Connect is the web app that shows drives, documents, and their editors. A project changes it through `powerhouse.config.json`, route files in `hosts/connect/routes/`, two style sheets, host files in `hosts/`, and the packages it installs.

## Find the page for your change

| Change | Where | Page |
| --- | --- | --- |
| App name, icon, loading image, home background, colors, fonts | `connect.branding` and `connect.home` in `powerhouse.config.json`, and `hosts/connect/style.css` | [Theme and brand Connect](08-styles-and-branding.md) |
| Default drives, package registry, Sentry, OpenPanel, base path | `connect.*` in `powerhouse.config.json`, no code | [Connect runtime config](09-runtime-config.md) |
| Reactor feature flags, document policies, in-page Renown sign-in | `connect.reactor` and `connect.renown` in `powerhouse.config.json` | [Reactor and sign-in settings](10-reactor-and-sign-in-settings.md) |
| A page, a sidebar link, a settings tab, a page title | A route file in `hosts/connect/routes/` | [Add a page to Connect](02-add-a-page.md) |
| What a page loads, links, search params | The route's `loader` and `validateSearch`, and the `@powerhousedao/reactor-browser` hooks | [Load data and navigate in a route](03-load-data-and-navigate.md) |
| A list of every document of one type | `useDocumentsOfType` | [List documents of one type across drives](04-list-documents-of-a-type.md) |
| An editor or a drive app inside your own page | `EditorDocumentProvider`, `DriveProvider` | [Render an editor or a drive app in a route](05-render-an-editor-in-a-route.md) |
| The sidebar, the layout, the loading screen | `hosts/connect/routes/_app.tsx` | [Change the layout and the loading screen](06-change-the-layout.md) |
| The view of a modal | `staticData.modals` and `staticData.modalFrame` on a route | [Open and restyle modals](07-modals.md) |
| The home page, a drive's page, the settings page, the 404 page | A route file at the path of Connect's route | [Override Connect's routes](11-override-connect-routes.md) |
| Several Connects with different routes, config, or plugins | `hosts/<name>/host.js` | [Hosts and Connect plugins](12-hosts-and-plugins.md) |
| Pages that other Connects get from your package | The package's `hosts/connect/routes/` | [Offer routes from a package](13-offer-routes-from-a-package.md) |
| A drive's own view | A drive app | [Create a drive app](../05-drive-apps/01-create-a-drive-app.md) and [Attach a drive app to a drive](../05-drive-apps/03-attach-an-app-to-a-drive.md) |
| How an editor reads and changes its document | The editor's props and hooks | [Read and change the document](../04-editors/02-read-and-change-the-document.md) |
| Type errors, a symptom, an older project | | [Troubleshoot Connect customizations](14-troubleshooting.md) |

## Project routes join Connect's router

Connect routes with [TanStack Router](https://tanstack.com/router) file routes. The files in the project's `hosts/connect/routes/` folder join Connect's own routes in one router. `ph init` doesn't create the folder. Create it when you add the first route.

- A file in `_app/` renders inside Connect's layout, beside the sidebar. Its route id starts with `/_app`, and its URL doesn't. For example, `_app/inventory.tsx` declares `createFileRoute("/_app/inventory")` and is served at `/inventory`.
- A file outside `_app/` is a full page, without Connect's layout.
- `ph vetra`, `ph connect studio` and `ph connect build` serve the folder. `ph build` type-checks it and ships the routes the package offers to other Connects.
- The build writes the route tree to `.ph/connect-routes.gen.ts`, which types route ids, `Link`, `useNavigate`, loader data, and search params. Don't edit it.
- Connect uses the project's copy of `@tanstack/react-router`. `ph init` adds it as a peer and dev dependency at the version Connect is built with. Don't add a second version.

A route's `loader` reads Connect's state from the router context, `context.store`, which holds the drives and the reactor client. Components read live data with the `@powerhousedao/reactor-browser` hooks.

## Routes describe themselves in `staticData`

| Key | Effect |
| --- | --- |
| `nav` | Lists the route in the sidebar. |
| `settings` | Makes a child of `/settings` a settings tab. |
| `sidebar` | Hides or collapses the sidebar on the route and its children. |
| `modals` | Replaces the view of a modal while the route matches. |
| `modalFrame` | Lays out every core modal while the route matches. |

## Connect's routes and the generic plugin

Connect's own routes come from `@powerhousedao/connect-core`. Each route file of `@powerhousedao/connect` exports `options`, which holds everything but the component: the loader, the search params, the pending view, and the title. A project file at the same path replaces Connect's route. It spreads `options` and sets its own `component`.

The generic plugin draws Connect's sidebar, home page, drive views, and settings tabs. Its id is `@powerhousedao/connect/plugins/generic`. You name it in a host's `runner.plugins`, and you can't import it as a module. A host that leaves it out shows core's plain views: a header, an index of the drives, a directory listing for a drive, and a JSON view for a document without an editor. A project's route file wins over both.

A drive shows the drive app its `preferredEditor` names. Without one, or when no loaded package has that drive app, Connect shows its built-in Drive Explorer. A host without the generic plugin shows core's directory listing instead.

## Imports for routes and layouts

| Import | What it holds |
| --- | --- |
| `@powerhousedao/connect/layout` | Core's layout parts: `ContentOutlet`, `ModalDialog`, `SidebarItem`, `useConnectChrome`, `useDriveRouteData`, `useNavRoutes`, `useSidebarMode`. |
| `@powerhousedao/connect/generic` | Everything in `/layout`, plus the generic plugin's parts: `AppLayout`, `ConnectSidebar`, `SidebarDriveItems`, `SidebarNavItems`, `OpenDocument`, `genericSettingsTabs`, and the home page's `ConnectHomeScreen`, `HomeDriveItem`, `HomeAddDriveItem` and `useVisibleDrives`. |
| `@powerhousedao/connect/router` | Connect's router helpers, such as `isDriveNotFound` and `useDriveRouteIds`. |
| `@powerhousedao/connect/routes/<path>` | The `options` of one of Connect's routes, for an override. |
| `@powerhousedao/connect-core/router` | Core's router helpers, for routes a package offers to other Connects. |

## Read Connect's source

- `node_modules/@powerhousedao/connect/src/routes/` holds Connect's route files, the paths a project overrides.
- `node_modules/@powerhousedao/connect-core/src/router/` holds the `staticData` types, the router context, search params, and titles.
- `node_modules/@powerhousedao/connect-core/src/routes/` holds the `options` of each core route, and `src/views/` holds core's views.
