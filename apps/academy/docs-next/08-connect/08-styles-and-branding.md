---
title: Theme and brand Connect
description: Set Connect's colors, fonts, and CSS in `hosts/connect/style.css`, style a package's editors and routes in `style.css`, and set Connect's name, icons, loading image, and home background in `connect.branding` and `connect.home`. Read it to change how Connect looks.
---

# Theme and brand Connect

Connect's look comes from two style sheets and the `connect.branding` and `connect.home` blocks of `powerhouse.config.json`. Vetra Studio applies style sheet edits without a reload. When `powerhouse.config.json` changes, `ph vetra` and `ph connect studio` restart their Connect dev server, and the open tab reloads.

## Where styles live

The page builds two files as one Tailwind build:

| File | Holds | Ships with the package |
| --- | --- | --- |
| `style.css` | Connect's imports, then the tokens and rules the package's editors and routes use. | Yes. `ph build` compiles it to `dist/style.css`. |
| `hosts/connect/style.css` | This Connect's theme: token values and global rules. The host's build adds it after `style.css`. | No. `ph build` never reads it. |

```css
/* style.css */
@layer properties, theme, base, components, external-packages, utilities;
@import "tailwindcss";
@import "@powerhousedao/connect/tailwind.css";

/* A token the package's editors use. */
@theme {
  --color-brand: #f60;
}
```

- `@powerhousedao/connect/tailwind.css` brings the design system's tokens, core's theme, Connect's own rules, and the `@source` lines for the classes Connect's code uses. Tailwind generates those classes in the project's build, next to the project's own.
- Import `@powerhousedao/connect/tailwind.css` only. Importing a second build, such as `@powerhousedao/connect/style.css`, emits the utilities again in source order, so a later `.px-3` beats an earlier `.pl-7`.
- Third-party CSS, such as toasts, the JSON viewer and the workflow canvas, comes in through `vendor.css` files: plain rules that Tailwind passes through.
- The design system defines the `dark` variant, `.dark` on `<html>`, so a project's `dark:` classes follow Connect's theme toggle.

## Theme Connect

Put Connect's theme in the host's style sheet:

```css
/* hosts/connect/style.css */
@theme static {
  --color-red-700: #b42318;
}

/* A semantic token: set its light value and its dark one. */
:root {
  --primary: #0a5bc4;
}

:root.dark {
  --primary: #6aa8ff;
  --background: #16181c;
}
```

- Override tokens in `@theme static`. Tailwind emits only the tokens the page's own classes use. Without `static`, an override of a token that only a package uses never reaches the page, and the package's class keeps Connect's default.
- The semantic tokens to override are `--background`, `--foreground`, `--primary`, `--muted`, `--border` and the others in the design system's `theme.css`. Each has a light value on `:root` and a dark one on `.dark`. Set both: a `:root` override alone ties with `.dark`, comes later, and wins in the dark theme too.
- Plain rules outside a `@layer` win over all of Connect's CSS, which is layered. To let utilities override a rule, put it in `@layer components`.
- The host's file sits beside its routes folder: `hosts/connect/style.css` for `hosts/connect/routes/`, `hosts/lab/style.css` for a host whose `runner.routes` is `hosts/lab/routes`. `ph connect studio`, `ph connect build`, `ph connect preview`, `ph vetra` and `ph run <host>` add it, and the loading screen's inline CSS includes it.

## Style a package's editors and routes

`ph build` writes the package's style sheet, `dist/style.css`, from the root `style.css`. It holds the package's own classes and rules, without Tailwind's reset or Connect's classes, because the Connect that loads the package has those.

- The package's classes can use Connect's tokens, variants and plugins, such as `bg-background`, `text-core-fg`, `dark:` and `scrollbar-thin`. The build references Tailwind's theme and `@powerhousedao/connect/theme.css` and emits none of them. The classes read the tokens from the page.
- Tailwind scans the package's browser build, `dist/browser`, so only code that ships adds classes. Host-only routes, such as `_app.tsx`, add none.
- The options of the project's `@import "tailwindcss"`, such as `prefix(...)` and `important`, carry over. `source(...)` and `theme(...)` don't, because the build sets both.
- The rest of `style.css` goes in as written: the package's `@theme` tokens, `@utility` definitions and plain rules. A token or rule set there reaches every Connect that loads the package, so keep a Connect's theme in its host file.
- The style sheet is in the `external-packages` layer: after Connect's reset in the layer order, so it styles the package's editors, and before Connect's utilities. It declares Connect's layer order first, so the order holds whichever style sheet loads first.
- Connect loads the style sheet with the package: from the registry's CDN for a registry package, and with the package's code for a package installed with `ph install --local`. `style.css` imports no packages. The project's build doesn't scan a local package either, so the package's tokens and rules come only from its own `dist/style.css`.

## Set Connect's name, icons, and loading image

Set these keys under `connect.branding` in `powerhouse.config.json`. `null` or a missing key keeps the default.

| Key | Sets | Default |
| --- | --- | --- |
| `appName` | The browser tab title, the installed app's name and the in-app brand text. | `"Powerhouse Connect"` |
| `icon` | Connect's icon master, a 1024×1024 PNG or an SVG. Connect finds the favicons and installed-app icons next to it as `<name>_16x16.png`, `_32x32`, `_64x64`, `_192x192` and `_512x512`. The 64-pixel one is the in-app logo. | Connect's icon |
| `favicon` | The browser tab icon: a `.ico`, `.svg` or `.png` file relative to the project. | `icon` |
| `loader` | The loading image at first paint, while Connect starts, and while a drive or an editor loads. A path gets a pulse. `{ src, animation, size }` sets `animation` to `"pulse"`, `"spin"` or `"none"`, and `size` in pixels from 16 to 512. | Connect's animated logo, 96 pixels |

- An image is a path relative to the project, a URL, or a data URI.
- `appName` also names the installed app, unless `connect.pwa.manifest` sets `name` or `short_name`.
- `favicon` is a build input. `ph connect studio` serves it, and `ph connect build` builds it as `icon.ico`, `icon.svg` or `icon.png`, keeping its type. The built `powerhouse.config.json` leaves the path out. `ph connect build --favicon <path>` wins over it.
- To set `appName` from the command line, run `ph connect config --app-name "<name>"`.

## Set the home background and explorer icons

The generic plugin owns these keys. A host without it ignores them.

- `connect.home.background` is the home page's background. A single image sits in the bottom-right corner. `{ color, layers }` lays images over a page color. Each layer takes `src`, `position` with distances to the edges, `width`, `height`, their `min` and `max` forms, `opacity` and `fade`. `color` and `src` take one value or `{ light, dark }`. `null` keeps the bundled gradient. `ph connect config --home-background <image>` sets one image, and `""` resets it.
- `connect.drives.icons` sets the Drive Explorer's icons: `localDrive`, `remoteDrive`, `folder` and `document`, plus `documents`, an object keyed by document type such as `"acme/invoice"`.

## Brand one host

A host's `config` merges over the project's `connect` block field by field, so a host inherits what it doesn't set:

```js
// hosts/lab/host.js
export default {
  name: "lab",
  runner: { module: "@powerhousedao/ph-cli/runners/connect" },
  config: { branding: { appName: "Lab", favicon: "hosts/lab/icon.svg" } },
};
```

- `ph run lab dev` serves the favicon. `ph run lab build` builds it with its type and links it from `index.html`.
- `ph run lab build` bakes the host's `config` into the build, over `powerhouse.config.json`. The `<title>` and the loading screen take its `branding.appName`, and the build uses its `app.basePath` and `pwa`.

Hosts are in [Hosts and Connect plugins](12-hosts-and-plugins.md).
