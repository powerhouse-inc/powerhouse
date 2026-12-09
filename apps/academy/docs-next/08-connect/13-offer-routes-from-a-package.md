---
title: Offer routes from a package
description: Ship pages and settings tabs in a package's `hosts/connect/routes/` so every Connect that installs it gets them, what an offered route may import, and how to register routes with `registerConnectRoutes`. Read it when a package adds pages to other Connects.
---

# Offer routes from a package

A package's `hosts/connect/routes/` adds routes to every Connect that loads the package, such as a **Reports** page or a settings tab. The Connect that installs the package needs no code.

## What a package offers

A package offers every route file in its `hosts/connect/routes/` except `_app.tsx` and the files that override Connect's `_app/` routes. Those two apply to the package's own host only. A child of an override joins the route with that id in the Connect that loads the package.

`staticData.nav` and `staticData.settings` list offered routes as they list a project's own routes. The package's style sheet styles its routes, as it styles its editors. See [Theme and brand Connect](08-styles-and-branding.md).

## How Connect loads them

- `ph build` builds the routes as the package export `./connect-routes`, `dist/browser/connect-routes.js`, in the same build as the rest of the package. It sets `connectRoutes: true` in the package's manifest.
- A module that an editor and a route both import, such as a store or a React context, is one chunk, so they share its state.
- Connect loads the routes when it loads a package with the flag. It removes them when the package is removed, replaced, or reinstalled.
- The routes join the loading Connect's routes by id: `/_app`, `/_app/settings`, `/_app/d/$driveSlug` and the others. Connect skips a route at an id it already serves and logs a warning.
- A deep link or a reload on a package's page waits up to 10 seconds for the package's routes to load before Connect shows its 404 page.
- Removing a package while one of its pages is open takes Connect to its home page first.
- Packages installed with `ph install --local`, `provider: "local"`, register in a production build through the page's import map, as they do on Connect's dev server.
- The project's own Connect doesn't load its package's routes this way. Its host build already has them.

## Imports in an offered route

Connect shares `@powerhousedao/connect-core`, `@tanstack/react-router` and `@powerhousedao/reactor-browser` with packages. It doesn't share `@powerhousedao/connect`.

| Import | From |
| --- | --- |
| `ContentOutlet`, `useDriveRouteData`, `useDriveRouteIds`, `ModalDialog`, `useNavRoutes`, `useSidebarMode` | `@powerhousedao/connect-core/router` |
| `SidebarItem` and other design-system parts | `@powerhousedao/design-system/connect` |
| Hooks, navigation, and actions | `@powerhousedao/reactor-browser` |
| Document models and editor components | The package's own code, such as `document-models/<name>` |

- `ph build` fails, naming the file, when an offered route imports `@powerhousedao/connect` or reaches a module that does. `npm run tsc` and `npm run lint` fail on it too. The rest of the package gets a warning, because its build would bundle its own copy of the Connect modules it uses, apart from Connect's state.
- The build bundles a copy of another package's runtime import, such as `@powerhousedao/shared`, which a project from `ph init` lists as a dev dependency only. Take the same helper from `@powerhousedao/reactor-browser` when it has one, such as `isFileNodeKind`.
- `@powerhousedao/connect-core` is a peer and dev dependency of a project from `ph init`. `ph migrate` adds it to an older project.

## Register routes from code

A package that Connect loads can also register routes from its own module with `registerConnectRoutes`. The registrations live in one registry per page, on `globalThis`, so a package bundled with its own copy of `@powerhousedao/connect-core` still reaches Connect. A production build shares `@powerhousedao/connect-core` and `@tanstack/react-router` through the import map, so the package and Connect use one router.

```tsx
import { registerConnectRoutes } from "@powerhousedao/connect-core/router";
import { createRoute } from "@tanstack/react-router";

// A settings tab. A router already running takes it in.
registerConnectRoutes(({ settingsRoute }) => [
  createRoute({
    getParentRoute: () => settingsRoute,
    path: "inventory",
    staticData: { settings: { label: "Inventory", order: 50 } },
    component: InventorySettings,
  }),
]);
```

- `registerConnectRoutes` returns a function that unregisters the routes.
- Connect skips a route at a path that another route serves, and logs a warning.
- Core's views use Tailwind classes and the tokens of `@powerhousedao/connect-core/theme.css`, such as `bg-core-bg` and `text-core-fg`. Core ships no compiled CSS. A Tailwind 4 host imports `@powerhousedao/connect-core/tailwind.css`, which imports the tokens and makes Tailwind scan core's sources. `@powerhousedao/connect/tailwind.css` does this already.
