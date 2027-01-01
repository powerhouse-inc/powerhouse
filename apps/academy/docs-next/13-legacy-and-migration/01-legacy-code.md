---
title: Legacy code
description: How to recognize a legacy document model and a legacy subgraph, the warning a project run in development prints about them, what 6.4 removes, and where to go next. Read it when a project has a `<name>.json` model, a `gen/` folder or a `BaseSubgraph` class.
---

# Legacy code

Powerhouse 6.3 has one way to write document models and subgraphs: document models declared with `defineDocumentModel`, and subgraphs that extend the `Subgraph` class. Code written the earlier way gives legacy document models and legacy subgraphs. They still load and run in 6.3, and a project run in development warns about them. 6.4 removes support for them.

## Recognize a legacy document model

A legacy document model is a directory under `document-models/` that holds:

- `<name>.json`, the model's specification;
- `v<n>/gen/`, code that earlier versions of codegen wrote from the specification;
- `v<n>/src/reducers/`, the reducers you write.

A directory with `gen/` but no `<name>.json` is a legacy document model too. A document model in the current form has `v<n>/definition.ts`, which calls `defineDocumentModel`, and no `gen/` folder.

Legacy document models come from three places:

- models made in Vetra Studio or through `reactor-mcp`, as `powerhouse/document-model` documents in the Vetra drive, which codegen turned into code;
- the former `--document` option of the 6.3 document model generator, which read a model from a file;
- models created before 6.3.

## Recognize a legacy subgraph

A legacy subgraph is a class under `subgraphs/` that extends `BaseSubgraph` but not `Subgraph`, with its schema as GraphQL SDL and a map of resolvers. A subgraph in the current form extends `Subgraph` and declares its schema in `static getSchema`. `Subgraph` itself extends `BaseSubgraph`, so the test is whether `Subgraph` is among the class's ancestors. [Legacy subgraphs](03-legacy-subgraphs.md) covers them.

## The warning in development

A host that runs the project in development prints one warning when the project has legacy document models or legacy subgraphs. For Switchboard, run `ph run switchboard dev`. The warning names the document type of each legacy document model and the class name of each legacy subgraph:

```text
Warning: This project has legacy document models (powerhouse/todo) and legacy subgraphs (SearchSubgraph). 6.4 removes support for them. Run `ph migrate --document-models --subgraphs` to convert them, or write document models with defineDocumentModel (`ph generate document-model --name <name>`) and subgraphs with the Subgraph class (`ph generate subgraph --name <name>`).
```

- It lists up to five names of each kind, then `and N more`.
- With only one kind, the warning names that kind and its `ph migrate` flag.
- A host prints it once per process and project. Connect's development server prints it once per page load in the browser console, for the legacy document models only.

No warning appears in a production host, a production build of Connect, an installed package, or the CLI commands.

The host rejects packages built with the removed `defineIndexSubgraph` helper. [Migrate an index subgraph](05-migrate-index-subgraphs.md) before you install the package on this host.

## What 6.4 removes

6.4 removes support for legacy document models and legacy subgraphs. Upgrade the project with `ph migrate`, then convert it.

## Where to go next

- To change a legacy document model and keep its form for now, read [Legacy document models](02-legacy-document-models.md).
- To change a legacy subgraph, read [Legacy subgraphs](03-legacy-subgraphs.md).
- To convert both to the current form, read [Migrate to the current form](04-migrate-to-the-current-form.md).
- To write a new document model or subgraph, start from [Create a document model](../02-document-models/02-create-a-document-model.md) or [Create a subgraph](../06-subgraphs/01-create-a-subgraph.md).
