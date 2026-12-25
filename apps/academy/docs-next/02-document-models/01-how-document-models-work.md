---
title: How document models work
description: What a document model is made of (state, scopes, modules, operations, reducers and versions) and how the files of a scaffolded model fit together. Read it before you create or change a document model.
---

# How document models work

A document model defines a document type: the state a document of that type holds, and the operations that change that state. You declare it in TypeScript with `defineDocumentModel` and the `ph` builders from `document-model`. Connect and Switchboard load the declaration and run its reducers.

## State lives in scopes

A document's state is split into scopes. Each scope has its own state and its own history of operations.

- `global` is required.
- `local` is optional. A model that declares it gets a second state root with its own operations.

The model declares the root type of each scope with the `ph` builders, and an initial value that every new document starts from. The root types take their names from the model's name: a model named `Invoice` has `InvoiceState` and, when it has a local scope, `InvoiceLocalState`.

A model declares only `global` and `local`. The platform keeps scopes of its own, such as `document`, outside the model.

## Actions become operations

You change a document by dispatching an action: an object with a type such as `ADD_LINE_ITEM`, an input, and a scope. The reducer for that action type applies it to the scope's state. The document's history then records the applied action as an operation.

When a reducer throws, the history still records the operation, with the error message in its `error` field. [Operation errors](05-operation-errors.md) covers what callers see.

Reducers are pure and synchronous. Every peer that holds a document replays its operations and must reach the same state. For that reason, ids, dates and random values come from the action's input, never from the reducer.

## Modules group operations

A module is a named group of related operations. Each operation declares up to three things:

- its input, declared with `ph.input`, unless it takes none;
- the errors its reducer can throw, a list of errors declared with `ph.error`;
- its reducer, `reduce(state, input, context)`, which changes `state` in place.

The names around an operation derive from its key. The key `addLineItem` gives the action creator `actions.addLineItem`, the action type `ADD_LINE_ITEM`, and the GraphQL input type `AddLineItemInput`. Nothing is generated from a module, so the declaration is the only place to change.

## Versions keep old documents working

A version is a complete declaration: state, modules, and reducers. A document records the version it was created with. Hosts reduce it with that version's reducers until something upgrades the document.

A change that existing documents cannot follow, such as a renamed field or a removed operation, therefore goes into a new version. The new version comes with an upgrade transition that converts a document from the version before. [Add a version](07-add-a-version.md) gives the steps.

## The files of a scaffolded model

`ph generate document-model --name Invoice` writes the model under `document-models/invoice/`:

| File | Holds |
| --- | --- |
| `v1/definition.ts` | `defineDocumentModel`: id, name, extension, author, state types, and initial values. It exports `invoiceModel`. |
| `v1/errors.ts` | The errors the operations throw, declared with `ph.error`. |
| `v1/modules/<module>.ts` | One module, declared with `invoiceModel.module(...)`. |
| `v1/index.ts` | The version: `invoiceModel.version({ modules: [...] })`, exported as `invoiceV1`. |
| `v1/tests/*.test.ts` | The version's tests. |
| `upgrades/index.ts` | The upgrade manifest: the versions the model publishes and the transition into each version after the first. |
| `index.ts` | The model's entry. It combines the versions and the manifest with `defineDocumentModelFamily`, then `materialize` turns each version into a module: `InvoiceV1`, and `Invoice`, the latest version. |

Codegen writes these files once and never regenerates them. They are yours to edit.

Codegen also maintains files that list every model of the project. Each one starts with a `DO NOT EDIT` header:

- `document-models/index.ts` exports each version of each model, such as `InvoiceV1`.
- `document-models/document-models.ts` exports `documentModels`, the list that hosts load.
- `document-models/upgrade-manifests.ts` exports `upgradeManifests`.

## Checks run when the file loads

`defineDocumentModel`, `module()`, `version()` and the `ph` builders check the declaration when its file is imported. A broken declaration throws a `DefinitionError` that lists each problem with a code, such as `PH-DM-STATE-ROOT-INVALID`, and a repair. `tsc` cannot see these errors. `ph model check` loads every model in the project and reports them. [State schema reference](09-state-schema-reference.md) lists the rules.

A model directory that holds a `<name>.json` file or a `gen/` folder is a legacy document model. [Legacy code](../13-legacy-and-migration/01-legacy-code.md) explains how to work on it.
