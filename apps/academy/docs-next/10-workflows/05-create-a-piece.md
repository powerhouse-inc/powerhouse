---
title: Create a piece
description: Scaffold a piece with `ph generate piece`, see the files it writes in `pieces/` and how the piece is registered, build it with `ph build`, and check that Switchboard offers it. Read it when a workflow needs a block that talks to your own service.
---

# Create a piece

A piece is a set of actions and triggers that a workflow can use as blocks. A project ships pieces in `pieces/`, next to its document models. Write one when no existing piece reaches the service or does the work. The API is the one of Activepieces: a piece you write is a valid Activepieces piece.

## Generate the piece

1. Run the command from the project root:

   ```sh
   ph generate piece crm --id @acme/piece-crm --auth custom
   ```

2. Check that `pieces/crm/index.ts` exists.
3. Add actions and triggers. See [Add actions and triggers to a piece](06-add-actions-and-triggers.md).

| Option | Values | Default |
| --- | --- | --- |
| `<name>`, `--name`, `-n` | The piece's name. The directory is its kebab case. | None |
| `--id` | The piece id, the `pieceName` that a workflow step holds. | Derived from the package name: `@acme/piece-crm` for a package `@acme/<anything>`. For a package `@acme/piece-<x>` that ships no other piece, the package name itself. |
| `--auth` | The connection the piece asks for: `custom`, a form you define; `secret`, one secret value; or `none`. | `custom` |
| `--description` | One line about what the piece connects to. | `Connect to <Name>.` |

Choose the id once. A workflow step names the piece by its id, so a new id breaks every workflow that uses the piece. For an unscoped package name, the command asks for the id in a terminal and takes the derived one in CI.

The command adds `@powerhousedao/pieces-framework` to `devDependencies` when it is missing, and installs it. To skip the install, add `--skip-install`. A dev dependency is enough: `ph build` puts the framework into each piece's bundle.

## What the command writes

| Path | Contents | Owner |
| --- | --- | --- |
| `pieces/crm/index.ts` | `crm`, the piece: `createPiece` with the display name, description, auth, logo, and the `actions` and `triggers` arrays. | You |
| `pieces/crm/lib/auth.ts` | `crmAuth`, the connection form. With `--auth none`, there is no file, and the piece's `auth` is `PieceAuth.None()`. | You |
| `pieces/crm/lib/logo.ts` | `CRM_LOGO`, an SVG of the piece's initials. Replace it with any image URL. | You |
| `pieces/index.ts` | `pieces`, the list of the pieces the project ships: `{ name: "@acme/piece-crm", entry: "dist/node/pieces/crm/index.mjs" }`. | Codegen adds entries. You can edit it. |
| `powerhouse.manifest.json` | `{ "id": "@acme/piece-crm", "name": "Crm" }` in `pieces`. | Codegen |

Codegen writes each file in `pieces/crm/` once, when it is missing. It never rewrites a file that exists.

`entry` is the module that `ph build` writes. An entry in `pieces/index.ts` has no `version`: a piece takes the version of the project's package. `ph build` fails on an entry that declares one.

## Register a piece again

- `ph generate piece --dir crm` adds `pieces/crm/` to `pieces/index.ts` and the manifest again. Run it after you write a piece by hand. For a directory that `pieces/index.ts` doesn't list, it derives the id from the package name, as `ph generate piece` does without `--id`.
- `ph generate piece --all` does the same for every directory in `pieces/` that has an `index.ts`. It also removes the manifest entries of directories that are gone. It leaves their entries in `pieces/index.ts`.

To rename a piece's directory and keep its id, change `entry` in its `pieces/index.ts` entry to the new path, such as `dist/node/pieces/<new-name>/index.mjs`. Then run `ph generate piece --all`. Registering the renamed directory with `--dir` instead gives it a derived id, which breaks the workflows that use the old one.

## Build the piece

Switchboard runs the built piece, not the source. Run `ph build` after each change:

```sh
ph build
```

`ph build` bundles each `pieces/<name>/index.ts` into `dist/node/pieces/<name>/index.mjs`, with its dependencies inside it. Two kinds stay outside: built-in modules of Node.js, and a package that needs a native addon or a WebAssembly module. The build lists such a package in the piece's `package.json` `dependencies`, and the host installs it before it loads the piece. Next to the bundle it writes `descriptor.json`, which describes the piece's auth, actions, and triggers, and a `package.json`. It also lists the piece in `dist/powerhouse.manifest.json`, with its version.

`ph build` runs `tsc` first. A piece with type errors can load and still fail in a run, so fix them before you publish.

## Check that Switchboard has it

`ph vetra` loads the project's piece list and runs the built bundles. While Vetra runs, it reloads the pieces when `pieces/index.ts` or the build output changes. Check the Switchboard log:

```text
Holding 1 package piece(s) on disk: @acme/piece-crm
```

A piece in the list without a bundle logs `Piece @acme/piece-crm of <package> is declared but not built at <path>`, and no workflow can use it. Run `ph build`.

In Workflow Studio, the piece's actions and triggers appear in the block list. A step pins the piece at the project's version, such as `pieceVersion: "1.4.0"`.

## Ship the piece

A package publishes its pieces with the rest of its code. See [Build and publish a package](../01-get-started/08-build-and-publish.md). A Switchboard that installs the package offers its pieces. A package that ships only pieces is an ordinary package, with the same files as any other.
