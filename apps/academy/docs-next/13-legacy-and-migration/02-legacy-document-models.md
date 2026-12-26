---
title: Legacy document models
description: What `ph generate` refuses in a project with a legacy document model (a `<name>.json` specification with `gen/` and `src/reducers/`), what you can still change in the model's files, and how to convert it. Read it when `ph generate` stops at a legacy document model, or when you must fix one before it is converted.
---

# Legacy document models

A legacy document model has a specification, `<name>.json`, code that earlier versions of codegen wrote from it, and the reducers you wrote in `src/reducers/`. A host still loads and runs it, but `ph generate` no longer writes this code. Convert the model with `ph migrate --document-models`. See [Migrate to the current form](04-migrate-to-the-current-form.md).

## What `ph generate` refuses

When a command would need a legacy document model or a legacy subgraph, it changes no file, exits with 1 and names the directories:

```text
ph generate no longer supports legacy document models and subgraphs, so nothing was written. This project has: document-models/todo.
Convert them with `ph migrate --document-models --subgraphs`, then run this command again.
```

| Command | Refused when |
| --- | --- |
| `ph generate document-model --dir <name>` | `<name>` is a legacy document model. |
| `ph generate document-model --all` | The project has a legacy document model. |
| `ph generate editor` | The document type belongs to a legacy document model. With `--all`, this counts for the document types of every editor. |
| `ph generate subgraph` | The directory holds a legacy subgraph. With `--all`, any directory. |

You can still create other modules with `--name` beside a legacy document model. Codegen keeps the legacy model in the exports of `document-models/`.

## Change a legacy model before you convert it

| Path under `document-models/<name>/` | What it is |
| --- | --- |
| `<name>.json` | The specification. `ph migrate --document-models` converts the model from this file. |
| `v<n>/gen/` | The code a host runs, written from the specification. |
| `v<n>/src/reducers/<module>.ts` | Your reducers. |
| `v<n>/tests/` | Your tests. |
| `upgrades/v<n>.ts` | Your transition into version n. |

You can change reducers, tests, and transitions in place. A reducer in `src/reducers/` is a method named `<operation>Operation(state, action)`. It reads its input from `action.input` and changes `state` in place. The rules in [Add operations](../02-document-models/04-add-operations.md) apply: reducers are pure, ids and dates come from the input, and optional inputs use `??`.

To change the state, an operation or an error, or to add a version, convert the model first. A change in `<name>.json` alone doesn't reach `gen/`, so hosts keep running the old model.

An editor of a legacy document model can read its document with the `useSelected<Model>Document()` hook from `hooks.ts`. The hook reads the document of the nearest `EditorDocumentProvider`, else Connect's selected document, so the editor also works in a route that renders it. See [Render an editor or a drive app in a route](../08-connect/05-render-an-editor-in-a-route.md).

## Check your work

- `npm run tsc`
- `npm run lint:fix`
- `npm run test:coverage`. Coverage counts `document-models/**/src/reducers/**` and must stay at 95% or more.
- `ph model check`, which checks legacy document models too. It warns with `PH-DM-ERROR-CODE-FORMAT` about an error code that isn't in SCREAMING_SNAKE_CASE, which the conversion refuses. Fix the code in `<name>.json`.
