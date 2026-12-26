---
title: Create a project
description: Create a Powerhouse project with `ph init` or copy one with `ph init --clone`, update the global `ph` with `ph self-update`, run the package scripts, run `ph` without a global install, and move the project to a new Powerhouse version with `ph migrate`. Read it to start a project, to update `ph`, or to upgrade a project.
---

# Create a project

`ph init <name>` creates a folder with a new Powerhouse project, installs its dependencies, and commits the files to a new Git repository.

## Install `ph`

`ph` is the command of the `ph-cmd` package. Install it globally:

```bash
npm install -g ph-cmd
```

With pnpm, run `pnpm add -g ph-cmd`. Inside a project, `ph` runs the `ph-cli` the project installed, so each command matches the project's Powerhouse version.

To create a project without a global install, run `npx ph-cmd init <name>`.

## Update `ph` itself

`ph self-update` updates the global `ph-cmd` with the package manager that installed it: npm, pnpm, Bun, or Yarn 1.

```bash
ph self-update
```

It installs the newest version of the release stream the running `ph` belongs to: `latest` for a stable version, `next` for a `-next.` version, and `dev` for any other prerelease. To pick the stream, pass `--tag`, such as `ph self-update --tag dev`. The new version runs from the next `ph` command on.

When `ph` can't tell how it was installed, or runs from a source checkout, `ph self-update` stops and prints the install command for each package manager.

Once a day, `ph` checks the registry and prints `A new version of ph-cmd is available` with the command to run. It stays silent with `CI=1` or `PH_NO_UPDATE_CHECK=1`, and when its error output isn't a terminal. Other values of `CI`, such as `true`, don't silence it.

`ph self-update` updates only the global `ph`. A project's Powerhouse packages change with `ph migrate`, below.

## Create the project

1. Go to the folder where you want the project.
2. Run `ph init` with the project name:

   ```bash
   ph init my-project
   ```

`ph init` then:

1. Creates the folder `my-project/`. It stops if the folder exists.
2. Runs `git init` and writes the project files. [Project layout](03-project-layout.md) lists them.
3. Installs the dependencies with the package manager.
4. Formats the files with `oxfmt`.
5. Commits every file with the message `ph init`.

The last line of its output reads `Successfully created project "my-project"`. If Git has no `user.name` or `user.email`, `ph init` skips the commit and says so. Commit the files yourself before you run `ph migrate`.

Without a name, `ph init` asks for one.

## Choose the package manager, version, and drive

| Option | Effect |
| --- | --- |
| `--pnpm`, `--npm`, `--yarn`, `--bun` | Install with this package manager. Without one, `ph init` detects one, starting with the package manager that launched `ph`. |
| `--package-manager <pm>`, `-p <pm>` | The same choice as one option: `npm`, `pnpm`, `yarn`, or `bun`. Pass it or one of the preceding flags, not both. |
| `--version <semver>` | Use this exact Powerhouse version. |
| `--tag <tag>` | Use the release tag `latest`, `staging`, `dev`, `rc` or `next`. The default is `latest`. |
| `--dev`, `--staging`, `--rc`, `--next` | Short forms of `--tag`. |
| `--remote-drive <url>` | Use a remote Vetra drive. `ph init` writes its URL to `vetra.driveUrl` in `powerhouse.config.json`. |

Run `ph init --help` for every option.

## Copy an existing project with --clone

To start a project from one you already made, pass its path to `--clone`:

```bash
ph init my-copy --clone ../my-project --pnpm
```

`ph init --clone` copies the project's files instead of writing new ones, and leaves out `node_modules/`, `.git/`, `dist/` and `*.tsbuildinfo` files. It then:

1. Runs `git init`.
2. Sets the new name in `package.json` and `powerhouse.manifest.json`.
3. Gives the copy its own ports in `powerhouse.config.json`, derived from the new name, so both projects can run at the same time.
4. Adds `hosts/` when the source has none.
5. Installs the dependencies offline, from the source's lockfile.
6. Commits the files.

The install never reaches the network, so every package in the lockfile must already be in the package manager's local store or cache. `--clone` works only with pnpm, which runs `pnpm install --frozen-lockfile --offline`, and npm, which runs `npm ci --offline`. The source needs `pnpm-lock.yaml` or `package-lock.json`. The cloned lockfile fixes the Powerhouse version, so `ph init` ignores `--version`, `--tag` and their short forms, and says so.

## Run the package scripts

`ph init` writes these scripts to `package.json`. Run them with `npm run <script>`, or the run command of your package manager.

| Script | Runs | Does |
| --- | --- | --- |
| `vetra` | `ph-cli run vetra` | Starts Vetra. See [Run the project](04-run-the-project.md). |
| `connect` | `ph-cli run connect` | Starts Connect alone, from `hosts/connect/host.js`. |
| `mcp` | `ph-cli mcp` | Serves `reactor-mcp` to a coding agent. `.mcp.json` and `.gemini/settings.json` run it. |
| `generate` | `ph-cli generate` | Runs `ph generate`. |
| `build` | `ph-cli build` | Builds the package into `dist/`. See [Build and publish a package](08-build-and-publish.md). |
| `tsc` | `ph-cli generate connect-routes && tsc && tsc -p hosts` | Type-checks the project and its host files. |
| `lint`, `lint:fix` | `oxlint --type-aware --type-check`, after `ph-cli generate connect-routes` | Lints the project. `lint:fix` fixes what it can. |
| `format`, `format:check` | `oxfmt` | Formats the files, or checks the format. |
| `test`, `test:watch`, `test:coverage` | `vitest` | Runs the tests. See [Check your work](07-check-your-work.md). |
| `check-circular-imports` | `npx dpdm -T ./index.ts` | Lists circular imports. |

## Run `ph` without a global install

These docs write commands as `ph <command>`. Without a global `ph`, run the project's own `ph-cli` from the project root, with the package manager that installed the project. These are the commands `ph` itself runs in a project:

| Package manager | Command |
| --- | --- |
| npm | `npx ph-cli <command>` |
| pnpm | `pnpm exec ph-cli <command>` |
| Yarn 1 | `yarn exec ph-cli -- <command>` |
| Yarn 2 or later | `yarn exec ph-cli <command>` |
| Bun | `bun x ph-cli <command>` |

For example, with npm, `npx ph-cli generate document-model --name Invoice`. The package scripts call `ph-cli` too, so `npm run vetra` and the other scripts work without a global `ph`.

## Update the project to a new Powerhouse version

`ph migrate` moves the project to another Powerhouse version and updates the files `ph init` wrote.

1. Commit your changes. `ph migrate` stops when `AGENTS.md`, `CLAUDE.md` or another agent file has uncommitted changes.
2. To see the changes first, run `ph migrate --dry-run`. It prints a diff of each file and writes nothing.
3. Run the migration:

   ```bash
   ph migrate
   ```

4. Review the changes with `git diff`.

Without a version, `ph migrate` moves to the newest version of the project's release channel, such as `latest` or `dev`, and prints which channel it chose. To pick a version, pass a semver version or a tag: `ph migrate 6.3.0`, or `ph migrate dev`.

`ph migrate` runs the migration of the target version's `ph-cli`. It:

- Updates the Powerhouse dependencies in `package.json`, and the scripts that still hold an earlier scaffold's value. A script you changed stays, and `ph migrate` names it.
- Rewrites the files it owns, such as the Powerhouse block of `AGENTS.md`. It adds the keys and entries that `tsconfig.json`, `.oxlintrc.json` and `.oxfmtrc.json` lack, and keeps your values.
- Adds `hosts/` when the project has none.
- Installs the dependencies and updates the exports and the manifest entries of every module. It doesn't change the code of legacy document models and legacy subgraphs, and names them in a warning.

`ph migrate` stops when it can't look the target version up in the npm registry, or when the project's `@powerhousedao/codegen` doesn't match its `ph-cli`. To migrate offline, or with mismatched versions, add `--force`. It skips both checks and runs the migration of the `ph-cli` installed in the project, instead of the target version's. A forced migration can miss changes that only the target version's migration makes, so prefer a run without `--force`.

`ph migrate --document-models --subgraphs` converts legacy document models and legacy subgraphs instead. See [Migrate to the current form](../13-legacy-and-migration/04-migrate-to-the-current-form.md).
