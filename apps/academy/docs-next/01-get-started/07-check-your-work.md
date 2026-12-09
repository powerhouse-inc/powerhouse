---
title: Check your work
description: The commands that type-check, lint and test a Powerhouse project, the 95% coverage threshold for reducers, `ph model check`, `ph model inspect`, and the false errors you see while dependencies install. Read it after a change, before you call the work done.
---

# Check your work

After a change, run the type check, the linter and the tests from the project root. After a change to a document model or a subgraph, also run `ph model check`.

## Run the checks

| Command | Checks | Run it |
| --- | --- | --- |
| `npm run tsc` | Types of the project and of the host files in `hosts/`. | After every change. |
| `npm run lint:fix` | Lint rules, with type information. Fixes what it can. | After every change. |
| `npm run test` | Every test, with Vitest. | After every change. |
| `npm run test:coverage` | Every test, and the coverage of the reducers. | After a reducer change. |
| `ph model check` | Every document model in the project, and the project's `Subgraph` classes. | After a document model or subgraph change. |

`npm run tsc`, `npm run lint` and `npm run lint:fix` first run `ph-cli generate connect-routes`, which writes `.ph/connect-routes.gen.ts`, so Connect routes type-check against the current route tree. `npm run lint` lints without fixing.

To format the files, run `npm run format`. `npm run format:check` reports files that need it.

## Keep reducer coverage at 95%

`npm run test:coverage` fails when the reducers are below 95% on lines, branches, functions, or statements. `vitest.config.ts` sets the threshold and measures these files:

- `document-models/**/v*/modules/**`, the modules of a document model declared with `defineDocumentModel`
- `document-models/**/src/reducers/**`, the reducers of a legacy document model

To raise the coverage, add tests in `document-models/<name>/v<n>/tests/`. Don't lower the threshold. See [Test a document model](../02-document-models/06-test-a-document-model.md).

## Check document models

`ph model check` reads every document model in the project and checks it. It writes nothing. `tsc` can't run these checks, because a document model is built when its module runs.

`ph model check` also loads the project's `Subgraph` classes and checks them. See [Define a subgraph's schema](../06-subgraphs/02-define-the-schema.md#report-errors).

| Exit code | Meaning |
| --- | --- |
| `0` | The document models are valid, or the project has none. |
| `1` | At least one document model or subgraph is invalid. |
| `2` | The check couldn't run, for example because a module failed to load. |

`ph model check --json` prints one JSON report and nothing else. The command is experimental: its output can change in any release.

## Inspect document models

`ph model inspect` describes the project's document models without checking them, and writes nothing. For each document model it prints its digest and compatibility, and for each version the source, scopes, scalars, and operations.

To describe one version, pass `<documentType>@<version>`:

```bash
ph model inspect acme/invoice@1 --json
```

With a version, the JSON report also holds that version's full definition. `--json` prints one JSON report on stdout and nothing else. Logs, including what the project's modules print while they load, go to stderr. The exit codes are those of `ph model check`, and a malformed selector exits with `2`. The command is experimental: its output can change in any release.

## Ignore errors while dependencies install

While a package manager installs dependencies, `npm run tsc` and `npm run lint` report errors that go away once the install ends, such as `TS2305` for an import from `document-model`. An install runs during these steps:

- `ph init` and `ph migrate`
- `ph generate processor` and `ph generate subgraph`, when they add dependencies
- Vetra Studio's code generation, while `getCodegenStatus` shows `waiting-for-install`

Wait for the install to end, then run the checks again. In Vetra Studio, wait until `getCodegenStatus` returns `settled: true`.
