---
title: Build and publish a package
description: Build the project into `dist/` with `ph build`, publish it with `ph publish`, gate a release on the model checks, unpublish a version, and add, list, inspect or remove Powerhouse packages with `ph install`, `ph list`, `ph inspect` and `ph uninstall`. Read it when a package is ready to ship, or when a project needs another package.
---

# Build and publish a package

`ph build` builds the project into a package in `dist/`. `ph publish` publishes it to the Powerhouse registry, and `ph install` adds a published package to another project.

## Build the package

Run:

```bash
ph build
```

`npm run build` does the same. `ph build` runs `tsc` first. If `tsc` reports type errors, `ph build` asks whether to go ahead, and stops where it can't ask.

It writes to `dist/`:

- A browser bundle and a Node.js bundle of the document models, scalars, editors, subgraphs, and processors
- Type declarations
- The package's style sheet, from `style.css`

`--out-dir <dir>` writes somewhere else. `--ignore-type-errors` builds without asking, but a package built that way can fail at runtime, so don't publish it. Run `ph build --help` for every option.

The browser bundle leaves out the dependencies that Connect shares with every package, such as `document-model`, `@powerhousedao/reactor-browser` and `zod`, and imports them from Connect at runtime. Two copies of one of them in a page break the checks that compare instances. `--no-shared-deps` bundles them into the package instead.

## Publish the package

`package.json` lists only `dist/` in `files`, so the published package holds the build.

1. Set `version` in `package.json`.
2. Build the package with `ph build`.
3. Sign in with `ph login`. `ph publish` also accepts a login from `npm adduser --registry <url>`.
4. Publish:

   ```bash
   ph publish
   ```

`ph publish` runs `npm publish` against the Powerhouse registry, `https://registry.vetra.io` by default. To publish elsewhere, pass `--registry <url>`, set `PH_REGISTRY_URL`, or set `packageRegistryUrl` in `powerhouse.config.json`. In that order, the first one set wins.

`ph publish` passes other arguments to `npm publish`. A prerelease version, such as `1.0.0-dev.1`, needs a tag: pass `--tag dev`. Without one, `ph publish` asks in a terminal and stops in CI.

The workflow `.github/workflows/sync-and-publish.yml` can publish the package to npm instead.

To publish with plain `npm publish` and install with `npm install` against the Powerhouse registry, run `ph registry-login` after `ph login`. It writes a registry token to `~/.npmrc`, valid for 30 days unless `--expiry` sets another time, such as `7d`, `24h` or a number of seconds.

## Gate a release on the model checks

This gate is experimental: its commands and files can change in any release.

1. Build with `ph build --release`. It runs the release checks over every document model, and validates each one as a project that installs the package would. When the checks fail or can't run, the build stops and leaves the previous `dist/` as it was. When they pass, the build writes a release approval to `.ph/build/release-approval.json`.
2. Publish with `ph publish --require-approval`. It publishes only when the approval matches the package, and exits with `1` before it contacts the registry otherwise. It packs the package once, checks that tarball, and publishes it with `--ignore-scripts`, so a file changed after the check doesn't ship. It forwards only `--tag`, `--access`, `--otp`, `--dry-run`, `--provenance`, `--json` and `--loglevel` to npm.

Without `--require-approval`, `ph publish` checks an approval that exists and only warns when it doesn't match.

`ph model check --release` runs the same checks as `ph build --release` and writes nothing. `ph model check --prepack` loads nothing: it exits with `0` when the approval matches the package, `1` when it doesn't, and `2` when it can't tell. To make a plain `npm publish` stop too, add it as the `prepack` script in `package.json`, then build with `ph build --release` again, because the approval covers `package.json`:

```json
{
  "scripts": { "prepack": "ph-cli model check --prepack" }
}
```

## Release a package with indexes

For a package that [declares an index](../02-document-models/10-add-an-index.md), compare the release with the last approved `dist/index-manifest.json`. This also applies when you remove the last index.

1. Run `ph generate document-model --all` after changing the package exports. If you added a [subgraph](../06-subgraphs/07-publish-an-index.md), run `ph generate subgraph --all` too.
2. Ask the release operator for the baseline and the accepted release history. For a first release, use the operator's record that the package has no earlier indexes. Set `PH_INDEX_RELEASE_HISTORY` to the history file outside the project. Set `PH_INDEX_RELEASE_LINE` if the release line differs from `default`.
3. Run `ph model inspect --json --against baseline.json`. Check the changes and the actions for existing callers.
4. Run `ph build --release --against baseline.json --index-profile deployment.json`. Use the target host's profile. It lists the routes, audience references, capabilities, and limits. Omit `--index-profile` to skip the deployment check.
5. Keep `dist/index-manifest.json` with the release. With the same history available, run `ph model check --prepack` before you publish.

The build checks the declarations, the Node.js and browser exports, and the package that a consumer installs. A successful build doesn't enable a remote route.

## Unpublish a version

`ph unpublish` runs `npm unpublish` against the Powerhouse registry, never against npmjs.org:

- `ph unpublish` removes the `name@version` of the project's `package.json`.
- `ph unpublish <name>@<version>` removes one version.
- `ph unpublish <name>` removes the whole package, every version.

It asks `Unpublish <spec> from <registry>? [y/N]` first. `--yes` skips the question. `--registry <url>` picks another registry, as with `ph publish`.

## Install a package in a project

Run `ph install` with the package name:

```bash
ph install @acme/invoicing
```

By default, `ph install` adds the package to `packages` in `powerhouse.config.json` with the provider `registry`. Connect loads it from the registry at runtime.

With `--local`, `ph install` also installs the package into `node_modules`, with the provider `local`. A Connect build then bundles it. Use `--local` when the package's subgraphs or processors need native addons or WebAssembly modules. `ph install` warns about such a package.

When you run `ph install --local @acme/invoicing --registry <url>`, the command tells pnpm where to find packages in the `@acme` scope for that install. For later `pnpm install` runs, including CI, add the same registry to the project's `.npmrc`. For example, if `@acme` publishes to the Powerhouse registry, add `@acme:registry=https://registry.vetra.io/`. Leave other scopes on their own registries.

With pnpm, `--allow-build <package>` lets that package run its install scripts during a local install, such as `ph install --local @acme/invoicing --allow-build esbuild`. Repeat it for more packages. Other package managers ignore it, and so does an install without `--local`.

Vetra reads installed packages at startup. Restart Vetra after `ph install`. See [Run the project](04-run-the-project.md).

## Remove a package

Run `ph uninstall` with the package name:

```bash
ph uninstall @acme/invoicing
```

It runs the package manager's uninstall first, then removes the package from `powerhouse.config.json`. If the uninstall fails, `ph uninstall` stops and the package stays in `powerhouse.config.json`. Restart Vetra afterward.

## List the installed packages

`ph list` prints the `packages` of `powerhouse.config.json` under `Installed Packages:`, one `name@version` a line, or `No packages found in the project`.

`ph inspect <name>` lists the document models, editors, processors, subgraphs and pieces of a package in `node_modules`, from its `dist/powerhouse.manifest.json`. A package that only `packages` names, installed without `--local`, isn't in `node_modules`, and `ph inspect` prints `No manifest found in the package`.
