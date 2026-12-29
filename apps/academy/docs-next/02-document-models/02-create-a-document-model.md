---
title: Create a document model
description: Plan a document model, scaffold it with `ph generate document-model --name`, and replace the example state, operations, and tests. Read it when a project needs a new document type.
---

# Create a document model

`ph generate document-model --name <Name>` writes a working document model with one example module, and an editor for it. You then replace the example with the model's own state, operations, and tests.

## Plan the model

Decide these before you run the command:

- **Name.** Human-readable and capitalized, such as `Invoice` or `Book List`. It must start with a letter. Spaces drop out of code names: `Book List` gives the folder `book-list`, the export `BookList` and the state type `BookListState`.
- **Type id.** The document type stored in every document, written `<organization>/<type>`, such as `acme/invoice`. Pass it with `--id`. Without `--id`, the scaffold sets `<package>/<kebab-name>`, where `<package>` is the `name` in `package.json` without `@` and with `/` replaced by `-`. The package `@acme/things` gives `acme-things/invoice`. An id uses letters, digits, `.`, `_` and `-`, in segments joined by `/`. Each segment starts with a letter or digit.
- **Extension.** The file extension of exported documents. A leading dot is optional. Pass it with `--extension`, such as `--extension .inv`. Without it, the scaffold sets `.<kebab-name>`.
- **State.** The fields of the global state and their initial values, and whether the model needs a local scope. See [Define the state](03-define-the-state.md).
- **Modules.** Groups of related operations. Each operation has a reducer, and can have an input and errors. Name each operation for the user's intent, such as `addLineItem` or `setRecipient`.

In an interactive session, a coding agent presents this plan and waits for approval before it creates files. Without a user, it states the plan and continues.

## Scaffold the model

Run the command from the project root:

```bash
ph generate document-model --name Invoice
```

To set the type id and extension, for example to match an existing model, pass them as flags:

```bash
ph generate document-model --name Invoice --id acme/invoice --extension .inv
```

It prints each file it writes, then the type id and extension it used. In the package `@acme/things`, without `--id` and `--extension`:

```text
Wrote document-models/invoice/v1/definition.ts
Wrote document-models/invoice/v1/errors.ts
Wrote document-models/invoice/v1/modules/items.ts
Wrote document-models/invoice/v1/index.ts
Wrote document-models/invoice/v1/tests/document-model.test.ts
Wrote document-models/invoice/v1/tests/items.test.ts
Wrote document-models/invoice/upgrades/index.ts
Wrote document-models/invoice/index.ts
Wrote document-models/index.ts
Wrote document-models/document-models.ts
Wrote document-models/upgrade-manifests.ts
Wrote powerhouse.manifest.json
Created document model "Invoice" with document type acme-things/invoice and extension .invoice
Generated editor "Invoice Editor" in editors/invoice-editor
```

The command refuses, and writes nothing, when:

- a file it would write already exists;
- `editors/<kebab-name>-editor/` already exists;
- `powerhouse.manifest.json` already lists the type id, or another model declares it;
- a subgraph of the project already has the model's name in kebab case, unless you pass `--force`. Switchboard then serves the model's subgraph and refuses yours;
- `--id` or `--extension` is not valid;
- `--id`, `--extension` or `--force` is given without `--name`;
- `package.json` has no `name`.

[How document models work](01-how-document-models-work.md) explains each file.

## Replace the example

The scaffold holds a list of items with two operations, `addItem` and `setItemDone`. Replace them:

1. In `v1/definition.ts`, set `description`, `extension` and `author`. To change the type id you scaffolded, change `id` now, before any document of the type exists. `upgrades/index.ts`, `v1/tests/document-model.test.ts`, `powerhouse.manifest.json` and `editors/invoice-editor/module.ts` name the type too. To change the editor's type, see [Create an editor](../04-editors/01-create-an-editor.md#know-which-files-are-yours).
2. In `v1/definition.ts`, replace the example object type, the `scopes.global` schema and its `initialValue`. See [Define the state](03-define-the-state.md).
3. Replace `v1/modules/items.ts` with the model's modules, one file per module, and the example errors in `v1/errors.ts` with the errors they throw. List each module in `v1/index.ts`. See [Add operations](04-add-operations.md) and [Operation errors](05-operation-errors.md).
4. Replace the example tests in `v1/tests/`. See [Test a document model](06-test-a-document-model.md).
5. Build the editor in `editors/invoice-editor/editor.tsx`. See [Create an editor](../04-editors/01-create-an-editor.md).

## Check the model

Run these from the project root after each change:

- `ph model check`: loads every document model and reports declaration errors that `tsc` cannot see. It exits with 0 when the models are valid, 1 when one is invalid, and 2 when it cannot run.
- `npm run tsc`
- `npm run lint:fix`
- `npm run test:coverage`: runs the tests and fails when reducer coverage is under 95%.

[Check your work](../01-get-started/07-check-your-work.md) covers these checks for the whole project.
