---
title: Use a document model in code
description: What a document model's `index.ts` and the `document-models/` barrels export, the members of each version, the types to use, and how editors, tests, subgraphs, processors, and other packages import a model. Read it when code outside the model needs its actions, reducer, or types.
---

# Use a document model in code

Import a document model from its entry, `document-models/<name>/index.ts`. The entry exports one module per version and needs no generated code. The examples use a model named `Invoice`.

## Exports of the model's index.ts

| Export | Value |
| --- | --- |
| `Invoice` | The latest version. |
| `InvoiceV1`, `InvoiceV2`, and so on | One module per version. |
| `invoiceUpgradeManifest` | The model's upgrade manifest: its versions and transitions. |

The model exports no React hooks and no TypeScript types for its state. Derive the types from a version with the helpers below.

## Members of a version

Each version export is a `MaterializedDocumentModelModule` from `document-model`:

| Member | Use |
| --- | --- |
| `actions` | One action creator per operation, such as `actions.addLineItem(input)`, and the base actions `setName`, `setPreferredEditor`, `setSlug`, `undo`, `redo` and `noop`. A creator throws when the input does not match the declared input. |
| `reducer` | `reducer(document, action)` returns the next document. |
| `utils` | `createDocument(state?)`, `createState(state?)`, `fileExtension`, `loadFromInput`, `saveToFileHandle`, `isStateOfType`, `assertIsStateOfType`, `isDocumentOfType` and `assertIsDocumentOfType`. |
| `documentModel` | The model in the stored `powerhouse/document-model` format, which hosts read. |
| `definition` | The stored definition. |
| `version` | The version number. |
| `indexes` | Handles for the [indexes declared on this version](10-add-an-index.md), such as `InvoiceV1.indexes.byStatus`. |

## Types

Import these types from `document-model` and pass `typeof` a version:

| Type | Gives |
| --- | --- |
| `DocumentOf<typeof Invoice>` | The document: header, state, and operations. |
| `ActionOf<typeof Invoice>` | Any action the version's creators return. |
| `GlobalStateOf<typeof Invoice>` | The global state. |
| `LocalStateOf<typeof Invoice>` | The local state. |

For a type declared with the `ph` builders, `SourceOf<typeof LineItem>` is its value in the state. For a named input type, such as `ph.input("NewLineItemInput", { fields })`, `InputOf<typeof NewLineItemInput>` is the value a caller passes.

## Project barrels

Codegen rebuilds these files from every model in the project. Don't edit them.

| File | Exports |
| --- | --- |
| `document-models/index.ts` | Each version of each model, such as `InvoiceV1`, and `upgradeManifests`. A package with [package indexes](11-combine-indexes.md) also exports `indexes`. |
| `document-models/document-models.ts` | `documentModels`: every version of every model. |
| `document-models/upgrade-manifests.ts` | `upgradeManifests`: the manifest of every model. |

The project's root `index.ts` re-exports `documentModels` and `upgradeManifests`, next to `editors`, `processorFactory` and `manifest`.

## Import a model

- **An editor** imports the latest version by relative path. The scaffolded editor starts with these imports:

  ```typescript
  // editors/invoice-editor/editor.tsx
  import type { ActionOf, DocumentOf, EditorProps } from "document-model";
  import { Invoice as documentModel } from "../../document-models/invoice/index.js";
  ```

  It types its props as `EditorProps<DocumentOf<typeof documentModel>, ActionOf<typeof documentModel>>`, receives the document and `dispatch`, and dispatches `documentModel.actions.setName(name)`. See [Read and change the document](../04-editors/02-read-and-change-the-document.md).

- **A test** imports a version from the model's entry: `import { InvoiceV1 } from "../../index.js";`. See [Test a document model](06-test-a-document-model.md).

- **A subgraph or a processor** in the project imports the model by relative path, such as `../../document-models/invoice/index.js`. It builds actions with `Invoice.actions`, submits them through the reactor client, and types state with `GlobalStateOf<typeof Invoice>`. See [Read and write documents in a resolver](../06-subgraphs/03-read-and-write-documents.md), [How processors work](../07-processors/01-how-processors-work.md) and, for every read and write of the client, [Reactor client reference](../03-documents-and-drives/02-reactor-client-reference.md).

- **Another package** that installs the project imports a model from `<package>/document-models/<name>`, or the barrel from `<package>/document-models`. The project's `package.json` exports both paths.

Import a fixed version, such as `InvoiceV1`, where the code must not change when a new version arrives. Import `Invoice` where it should follow the latest version.
