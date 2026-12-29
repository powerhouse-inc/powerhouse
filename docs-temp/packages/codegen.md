# `@powerhousedao/codegen`

`packages/codegen` · published · v6.2.3-dev.9

---

## Purpose

The scaffolder behind every `ph generate` command, and the converter behind
`ph migrate`. It writes the first version of a document model, an editor, a
processor, a subgraph or an app, and the entire boilerplate of a new project. After
that the files are the author's: codegen only keeps the exports and the manifest up
to date.

A document model is written in code with `defineDocumentModel`, and a subgraph as a
`Subgraph` class. `ph generate` refuses the earlier forms (a specification with
`gen/`, a class that extends `BaseSubgraph`) and names `ph migrate`, which converts
them.

---

## Functionality

Four export sub-paths: `.`, `./templates`, `./file-builders`, `./name-builders`,
`./utils`.

### `src/codegen/` — the driver

| File | Role |
|---|---|
| `generate.ts` | The entry point every `ph generate *` command calls |
| `document-model-generation.ts`, `subgraph-generation.ts` | Scaffold and register models, editors and subgraphs |
| `legacy-input.ts` | The refusal of legacy document models and subgraphs |
| `kysely.ts` | Generates relational read-model table types |
| `migrate.ts` | `ph migrate` without flags: project files, dependencies, exports |
| `document-model-migration.ts`, `subgraph-migration.ts` | `ph migrate --document-models` and `--subgraphs` |
| `features.ts` | Feature flags controlling what gets generated |
| `utils.ts`, `types.ts`, `get-version.ts` | Supporting |

### `src/file-builders/` — one builder per artefact

`scaffold/` (models, editors, subgraphs), `document-model/` (the inventory and
the barrels), `editor-common.ts`, `app.ts`, `processors/`, `manifest.ts`, `index-files.ts`,
`project-index.ts`, `clis/`, and `boilerplate/`.

`boilerplate/` is the new-project generator, and its file list shows exactly what a
scaffolded Powerhouse project contains:

```
package.json.ts        tsconfig.json.ts       powerhouse.config.json.ts
powerhouse.manifest.json.ts                   pnpm-workspace.ts
vitest.config.ts.ts    oxlintrc.json.ts       gitignore.ts    npmrc.ts
index.html.ts          main.tsx.ts            style.css.ts
document-models/       editors/               subgraphs/      reactor.ts
docker/                github/                LICENSE.ts      README.md.ts
AGENTS.md.ts  CLAUDE.md.ts  claude/  cursor/  gemini/  mcp.json.ts
```

Note the last row: generated projects ship **AI-assistant configuration** —
`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.cursor/`, Gemini config and an `mcp.json`
that points at `reactor-mcp`. Agent-first tooling is baked into the scaffold, which
is consistent with Vetra's "agent-first builder platform" description.

### `src/templates/`

`scaffold/` (the model, editor and subgraph scaffolds), `document-editor/`,
`app/` (`components`, `config.ts`, `editor.ts`), `processors/`, `pieces/`,
`boilerplate/`, `cli-docs/`.

A document model is scaffolded once, with its tests, and is the author's from then
on. Codegen never writes model or subgraph code from a specification.

### `src/name-builders/`, `src/create-lib/`

Name derivation and library scaffolding. Existing files are changed through
**ts-morph**.

---

## Test infrastructure

This package's own suite is **minimal**, and deliberately so — the real testing
happens by generating projects and compiling them.

### In-package

`vitest run` covers scaffolding, registration, `ph migrate` and the converters in
`test/authoring/`. `import-direction.test.ts` is the architecture test: it fails
when a file brings back the generator that turned a specification into `gen/`, or
the scaffold of a `BaseSubgraph` class. Projects written by earlier versions are
recorded in `test/fixtures/legacy-models/` and `test/fixtures/legacy-subgraph/`.

### The real harness: `test/codegen`

`pnpm test:codegen` → `pnpm --filter=test-codegen run test`, which runs
**`bun test --timeout 1000000 --preload ./setup.ts ./tests/*.test.ts`**.

That harness (15 test files) generates whole projects with `ph generate`, then
typechecks and builds them. It depends on `codegen`, `ph-cli`, `common`, `config`,
`connect`, `design-system`, `reactor`, `reactor-api`, `reactor-browser`, `shared`
and `document-model` — i.e. it can only pass if the generated code compiles against
the real published surface of all of them.

CI runs it separately: `.github/workflows/codegen-tests.yml`.

Additional end-to-end coverage: `test/package-e2e` (generate → publish → install →
run), `test/vetra-e2e` (generate through the Vetra UI), and
`test/test-consumer-project` (`pnpm typecheck:consumers`).

---

## How it is used

Depends on: `@powerhousedao/shared`, `document-model`.

```mermaid
graph TD
    dm["document-model<br/>DocumentModelModule shape"] --> cg["codegen"]
    shared["shared"] --> cg

    cg --> phcli["ph-cli<br/>ph generate *"]
    cg -.dev.-> phcmd["ph-cmd"]
    cg --> tcodegen["test/codegen"]

    phcli -- "writes files into" --> userproj["a user's project"]
```

| Consumer | How |
|---|---|
| `clis/ph-cli` | Every `generate` subcommand (`generate-document-model`, `generate-editor`, `generate-processor`, `generate-subgraph`, `generate-app`, `generate-migration-file`) calls into it |
| `clis/ph-cmd` | devDependency only |
