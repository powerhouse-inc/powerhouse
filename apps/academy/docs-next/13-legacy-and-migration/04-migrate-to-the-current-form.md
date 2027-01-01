---
title: Migrate to the current form
description: Convert legacy document models, legacy subgraphs, and operation errors declared as an object with `ph migrate --document-models` and `--subgraphs`, preview the change with `--dry-run`, and check the project afterward. Read it before you move a project to 6.4, or when a model fails to load because its `errors` must be a list.
---

# Migrate to the current form

`ph migrate --document-models` converts legacy document models into models declared with `defineDocumentModel`. It also rewrites models that already use `defineDocumentModel` but declare their operation errors as an object. `ph migrate --subgraphs` converts legacy subgraphs into classes that extend `Subgraph`. Neither flag upgrades a dependency.

`ph migrate` without these flags converts nothing. It moves the project to a Powerhouse release. It updates the Powerhouse packages in `package.json` and the project files, installs the dependencies, and updates the exports of the project's modules. It leaves the code of legacy document models and legacy subgraphs as it is, keeps them exported, and prints a warning that names them. The one exception is an old import of `generateMock` in a model's `tests/` folder, which it changes to `document-model/mock`.

## Prepare the project

1. Commit your work, so that `git diff` shows what the conversion changed.
2. Upgrade the Powerhouse packages with `ph migrate`.

   The conversion needs the project's `document-model` package, for models, and `@powerhousedao/reactor-api`, for subgraphs, at the version of your `ph` or later. With an older one, the conversion changes nothing and names the `ph migrate <version>` to run. A project whose document models have no `v1/` folder, the 5.x layout, first needs the `ph migrate` of 6.2.4. The error message gives the steps.
3. Preview the conversion:

   ```bash
   ph migrate --document-models --subgraphs --dry-run
   ```

   `--dry-run` prints the diff of every file the conversion would add, change or delete, and writes nothing.

## Convert document models

```bash
ph migrate --document-models
```

To convert some models only, name each directory with `--document-model`, as `<name>` or `document-models/<name>`. Repeat the flag for more directories:

```bash
ph migrate --document-model invoice --document-model document-models/customer
```

For each model, `ph migrate` prints one of these results:

- `document-models/invoice: converted acme/invoice (versions 1, 2); every version keeps its definition`
- `document-models/invoice: not a legacy document model; nothing to convert`, only for a model you named with `--document-model`.
- `document-models/invoice: not converted`, followed by each reason as `<file>:<line>: <reason>` and the repair to make.

When the project has nothing to convert, it prints `No legacy document models to convert.` `ph migrate` exits with 1 when a requested model was not converted. Fix what the reason names and run the command again.

`ph migrate` loads each converted model again and compares every version with the definition stored in `<name>.json`. A model whose state, operations, inputs or errors would change keeps its files, and the output says why.

A state or input type named like a scalar, such as `Address`, stops the conversion. With `--rename-conflicting-types`, the converter prefixes the type with the model's name instead, such as `InvoiceAddress`. The GraphQL type name changes, so queries that name it need the new name.

## What changes in a converted model

| Before | After |
| --- | --- |
| `<name>.json` | Removed. |
| `v<n>/gen/`, `actions.ts`, `module.ts`, `utils.ts`, `schema.graphql` | Removed. |
| `upgrades/upgrade-manifest.ts`, `upgrades/versions.ts` | Removed. `upgrades/index.ts` holds the manifest. |
| `index.ts` | Exports the family (each version, the latest one and the upgrade manifest), the `v<n>` upgrade transitions it exported, and every name the latest version exported. |
| | `family.ts`: materializes every version. |
| `upgrades/index.ts` | Rewritten in the layout `ph generate document-model --name` writes. |
| | `v<n>/definition.ts`: the state, metadata and operation inputs, declared with `defineDocumentModel`. |
| `v<n>/src/reducers/<module>.ts` | `v<n>/modules/<module>.ts`: the module's operations, with each reducer body kept. |
| | `v<n>/version.ts`: the version and its modules. |
| `v<n>/index.ts` | Exports every name the version's generated code exported, from the files below. |
| | `v<n>/schema.ts`: the types and Zod schemas. `v<n>/names.ts`: the model, its reducer, actions, `utils`, creators, guards, and factories. |
| Other files under `v<n>/src/` | Moved into `v<n>/`. |
| `v<n>/src/index.ts` | `v<n>/custom.ts`. |
| `v<n>/hooks.ts` | Kept. |
| `v<n>/gen/<module>/error.ts` | `v<n>/errors.ts`: one `ph.error` declaration per error name. See [What happens to operation errors](#what-happens-to-operation-errors). |
| `upgrades/v<n>.ts` | Kept. |

Code that imports the model's `index.ts` or a `v<n>/index.ts` keeps working unchanged, because both still export every name they exported. The converter rewrites imports of the removed files to the file that now declares each name, and regenerates the barrels in `document-models/`. A string that names a removed file, such as a path passed to `join`, does not stop the conversion; the output lists each one as a note with its file and line, so you can check what it is used for. [How document models work](../02-document-models/01-how-document-models-work.md) explains the new layout.

## What happens to operation errors

The converter writes `v<n>/errors.ts` with one `ph.error` declaration per error name, and each operation lists the errors it throws. Reducers that throw a generated error class by name now import the declaration. The names, codes, and descriptions stay the ones the model declares:

```typescript
// document-models/invoice/v1/errors.ts
import { ph } from "document-model";

export const DuplicateLineItem = ph.error("DuplicateLineItem", {
  description: "The id is taken.",
});

export const LineItemNotFoundError = ph.error("LineItemNotFoundError", {
  code: "LINE_ITEM_NOT_FOUND",
  description: "No line item has the id.",
});
```

- `code` appears only when it differs from the code that `ph.error` derives from the name.
- An empty `description` or `template` is left out.
- When operations describe one error in different words, the declaration gets the description that more than half of them use. The others list `LineItemNotFoundError.describe("...")`. When no description has a majority, or an operation has none, the declaration has no description and each operation lists its own.

The converter prints a `Note:` line for each of these:

- **Changed codes.** A generated class could report another code than the model declares, such as its own name. Rejections now report the declared code. Update code that compares the old one.
- **An error that no operation declares,** but that the project's code imports. `errors.ts` declares it. List it on the operations that throw it.
- **An `instanceof` check outside the model.** Replace it with [`is`](../02-document-models/05-operation-errors.md#recognize-an-error).

The converter never changes a name or a code. It refuses a model whose errors `ph.error` can't declare, before it writes any file:

| Refused | Fix in the model |
| --- | --- |
| A code that isn't in SCREAMING_SNAKE_CASE. An error without a code counts as having its name as the code. | Set a code such as `LINE_ITEM_NOT_FOUND`. |
| One name with several codes or several templates in a version, also across modules. | Give the error one code and one template in every operation, or split it into errors with their own names. |
| A name that isn't in PascalCase. | Rename the error to the name in the message. |
| A generated error class that the project's code imports but no operation declares, when its code isn't in SCREAMING_SNAKE_CASE. | Declare the error on the operations that throw it. If nothing throws it, remove the class. |

Make the fix in `<name>.json`, then migrate again. `ph model check` warns about a code in another case with `PH-DM-ERROR-CODE-FORMAT`, so you can find them before you convert.

## Rewrite operation errors declared as an object

An earlier form of `defineDocumentModel` declared each operation's errors as an object:

```typescript
// document-models/invoice/v1/modules/line-items.ts, inside operations, before
removeLineItem: global({
  input: ph.input({ fields: { id: ph.OID({ required: true }) } }),
  errors: {
    LineItemNotFound: {
      code: "LINE_ITEM_NOT_FOUND",
      description: "No line item has the given id.",
    },
  },
  // reduce
}),
```

Such a model no longer compiles and no longer loads. Importing it throws a `DefinitionError` with `PH-DM-DECLARATION-INVALID`:

```text
An operation's errors must be a list of ph.error classes, and these operations declare a record: "removeLineItem".
```

`ph migrate --document-models` rewrites it. Preview the change first:

```bash
ph migrate --document-models --dry-run
ph migrate --document-models
```

For each rewritten model, it prints:

```text
document-models/invoice: rewrote the record-form errors of acme/invoice (versions 1) to ph.error declarations; every version keeps its definition and error ids
```

The rewrite changes these files:

- `v<n>/errors.ts` gets one `ph.error` declaration per error name, by the rules of [What happens to operation errors](#what-happens-to-operation-errors). A plain error class with the same name in that file becomes the declaration.
- Each operation's `errors` becomes a list, such as `errors: [LineItemNotFound]`, and the module imports the errors. Reducers stay as they are, because `new errors.LineItemNotFound(...)` still works.

`ph migrate` keeps the new files only when the model loads and no version's state, operations, inputs, errors, or error ids changed. Otherwise it restores the old files and prints the differences.

While one model still declares its errors as an object, no legacy document model is converted. The output names the model to rewrite first.

`ph migrate` without flags loads every model to update the exports, so it stops at `Updating the barrels and the manifest...` when one declares its errors as an object. The packages are already upgraded then. Run `ph migrate --document-models`, and then `ph migrate` again.

### Fix a model the rewrite refuses

The refusals in [What happens to operation errors](#what-happens-to-operation-errors) apply, and so do these. `ph migrate` names the file and line of each, writes nothing for that model, and exits with 1.

| Refused | Fix |
| --- | --- |
| An error without `code`. Its code was its key, such as `LineItemNotFound`. | Add a `code` in SCREAMING_SNAKE_CASE. Rejections then report that code. |
| An error whose `name` differs from its key. | Rename the key to the name, or remove `name`. Either one changes the error's id. |
| A plain error class in `errors.ts` that no operation declares, when its `errorCode` isn't in SCREAMING_SNAKE_CASE. | Declare the error on the operations that throw it. If nothing throws it, remove the class. |
| An `errors` object held in a variable or built with a spread, and an option that isn't a string literal. | Write the errors in the operation, with string literals. |
| An error that `errors.ts` already declares with `ph.error`, while an operation still declares it in an object. | Rewrite each object that declares it as a list by hand. |
| A version that the model's `index.ts` doesn't export. | Export it, or rewrite its errors by hand. |
| An error that a version declares in an object, when a module it shares with another version declares the same name. | Declare the error in the other version's `errors.ts`, and rewrite by hand each object that declares it, in both versions. |

Rejections report the codes that the operations declare. A plain class in `errors.ts` could report another one. A `Note:` line lists each code that changes. The notes about unlisted errors and `instanceof` checks apply here too.

The rewrite skips test files, and every file outside the model's own directory. If one of those declares errors as an object, rewrite it by hand.

### Rewrite the errors by hand

1. In the `errors.ts` beside the version's `definition.ts`, declare each error name once with `ph.error`. Use the old key as the name, which keeps the error's id. Pass `code` when it isn't the name in SCREAMING_SNAKE_CASE. If the file has a plain class with that name, replace it.
2. In each module, import the errors and replace each `errors` object with a list. Where an operation described the error in its own words, list `LineItemNotFound.describe("...")`.
3. Run `ph model check` and `npm run tsc`.

[Operation errors](../02-document-models/05-operation-errors.md) explains the current form.

## Convert subgraphs

If the package uses `defineIndexSubgraph`, follow [Migrate an index subgraph](05-migrate-index-subgraphs.md) first. The command checks those subgraphs together and blocks writes when a field lacks proof.

```bash
ph migrate --subgraphs
```

`--subgraph <name>` converts only `subgraphs/<name>`. Pass the directory name, not a path: `--subgraph search`. Repeat the flag for more directories. Each converted subgraph keeps its schema and its resolvers, and becomes a class that extends `Subgraph`.

The project's `tsc` then checks the converted resolvers against the schema they serve. A resolver call that `tsc` rejects gets a cast with a `// ph migrate:` comment, so the project compiles and behaves as before. `ph migrate` lists every cast. With `--strict-resolvers`, the converter adds no casts, and the project does not compile until each resolver's types agree with its schema.

A subgraph that cannot keep the same schema is left as it is, with the reason. See [Legacy subgraphs](03-legacy-subgraphs.md).

## Check the project

1. Read `git diff`, and read each `Note:` line the conversion printed.
2. Run `ph model check`, `npm run tsc`, `npm run lint:fix` and `npm run test:coverage`.

   Coverage counts the converted reducers in `v<n>/modules/` only when `test.coverage.include` in `vitest.config.ts` lists `"document-models/**/v*/modules/**"`. `ph migrate` without flags adds it. If you upgraded the packages another way, add it yourself.
3. Fix each resolver cast with a `// ph migrate:` comment, then remove the cast.
4. Update code outside the project. A package that imports a converted model through `<package>/document-models/<name>` now finds only `<Name>`, `<Name>V<n>` and the upgrade manifest there. The converter rewrites imports in this project only.
5. Run the project in development. The legacy warning lists what is left to convert.

After the conversion, the files are the model's only source. Change the model in its files, as [Create a document model](../02-document-models/02-create-a-document-model.md) describes.
