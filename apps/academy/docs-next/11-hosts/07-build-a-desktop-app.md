---
title: Build a desktop app
description: Run the project as a desktop app with the `desktop` host, give it a name, icon, and window with `ph generate desktop-shell` and `hosts/desktop/app.json`, and build installers with `ph run desktop build`. Read it to ship the project as a native app for macOS, Windows, or Linux.
---

# Build a desktop app

The `desktop` host runs a production Switchboard and a built Connect together. Headless, it needs nothing beyond `ph`. In a native window, it runs inside a Tauri shell that `ph` generates from `hosts/desktop/app.json`.

## Run the stack headless

Switchboard loads the project's document models from `dist/`, and a Connect build empties `dist/`. Build in this order:

1. Run `ph run connect build`.
2. Run `ph build`.
3. Run `ph run desktop`.

At `run`, each member starts at its own default verb: the switchboard member at `run`, and the Connect member at `serve`. `ph run desktop serve` starts every member at `serve`.

The switchboard member keeps its store in `${userData}/.ph/reactor-storage`. From the command line, `${userData}` is the project root, so `ph run desktop` and `ph vetra` share one `.ph` folder. In the desktop app, the shell points it at the user's profile folder.

## Give the desktop app its identity

Run:

```bash
ph generate desktop-shell --name "Acme Ledger" --identifier com.acme.ledger
```

It writes three files to `hosts/desktop/`: `app.json`, a placeholder `icon.png` of 1024 by 1024 pixels, and a `.gitignore` for the generated shell. Without `--name`, the name is the package name. Without `--identifier`, it is `inc.powerhouse.desktop.<project>`. An existing `app.json` stays, unless you pass `--force`.

The `app.json` fields:

| Field | Meaning |
| --- | --- |
| `identifier` | A reverse-DNS app id, such as `com.acme.ledger`. Required. |
| `productName` | The desktop app's name. Required. |
| `icon` | A square PNG, relative to `app.json`. The build makes every platform's icons from it. Required. |
| `window` | `title`, `width`, `height`, `resizable`, `minWidth`, `minHeight`. |
| `background` | The loading page's background, the same shape as Connect's home background. `ph generate desktop-shell` copies `connect.home.background` here. |
| `loading` | The loading page's `background`, `color` and `accent` colors as hex, its `message`, and `dark` colors. `null` keeps the defaults. |
| `fileAssociations` | File types the desktop app opens: `ext` without the dot, `name`, `description`, `mimeType`. The scaffold associates `phd`. |
| `signIn` | Ask who uses the desktop app before the stack starts, so each user gets their own folder. |
| `updates` | Where the desktop app looks for new versions: `github` as `owner/repository`, or `endpoints`, and `pubkey`, the public key the releases are signed with. `null` turns updates off. |
| `shell` | Where the shell crate comes from: `path`, `git` with `tag` or `rev`, or `version`. Default: the published crate. |

`ph run desktop` refuses an `app.json` with an unknown field or a bad value, and names the field.

## Open the desktop app in a window

To open the stack in a native window, run:

```bash
ph run desktop dev
```

`dev` and `build` need Rust's `cargo` and the Tauri CLI, either `cargo tauri` or `@tauri-apps/cli` in the project. Without them, the command fails with install instructions. `dev` generates the shell in `hosts/desktop/tauri-shell/` and opens the window.

## Build installers

Run:

```bash
ph run desktop build
```

The build runs each member's own build, stages the stack into the shell, and runs `cargo tauri build` for the installers of the current system: NSIS on Windows, an app and a DMG on macOS, and DEB and AppImage on Linux. It prints where they are: `hosts/desktop/tauri-shell/target/release/bundle/`.

Each member's build gets the arguments after `build` that its runner reads, as in a compound host. Where the build can't ask, as in CI, a member's package build stops on type errors. Pass `--ignore-type-errors` after `build` to build despite them.

With `updates` in `app.json`, set `TAURI_SIGNING_PRIVATE_KEY` for the build. Without it, the build isn't signed, can't be offered as an update, and prints a warning. Keep the private key out of the repository.

Commit `app.json`, `icon.png` and the `.gitignore`. The `.gitignore` keeps the generated parts of `tauri-shell/` out of Git.

## Use a shell you maintain

Instead of `app.json`, `runner.shell.project` in `hosts/desktop/host.js` can point at a Tauri project you maintain. The scaffolded host file shows the commented-out form. With neither, `ph run desktop dev` fails, and `ph run desktop build` builds the members only.
