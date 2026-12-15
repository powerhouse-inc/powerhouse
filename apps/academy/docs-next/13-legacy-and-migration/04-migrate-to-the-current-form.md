---
title: Migrate to the current form
description: Convert legacy document models and legacy subgraphs with `ph migrate --document-models` and `--subgraphs`, preview the change with `--dry-run`, and check the project afterward. Read it before you move a project to 6.4.
---

# Migrate to the current form

`ph migrate --document-models` converts legacy document models into models declared with `defineDocumentModel`. `ph migrate --subgraphs` converts legacy subgraphs into classes that extend `Subgraph`. Neither flag upgrades a dependency.

`ph migrate` without these flags converts nothing. It moves the project to a Powerhouse release. It updates the Powerhouse packages in `package.json` and the project files, installs the dependencies, and regenerates code.

## Prepare the project

1. Commit your work, so that `git diff` shows what the conversion changed.
2. Upgrade the Powerhouse packages with `ph migrate`.

   The conversion needs the project's `document-model` package, for models, and `@powerhousedao/reactor-api`, for subgraphs, at the version of your `ph` or later. With an older one, the conversion changes nothing and names the `ph migrate <version>` to run. A project whose document models have no `v1/` folder, the 5.x layout, first needs the `ph migrate` of 6.2.2. The error message gives the command.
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

- `document-models/invoice: converted acme/invoice (versions 1, 2) to code-first; every version keeps its definition`
- `document-models/invoice: already code-first`
- `document-models/invoice: not converted`, followed by each reason as `<file>:<line>: <reason>` and the repair to make.

"Code-first" in this output means the current form. `ph migrate` exits with 1 when a requested model was not converted. Fix what the reason names and run the command again.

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
| | `v<n>/errors.ts`, when converted code still throws or imports a generated error class by name. |
| `upgrades/v<n>.ts` | Kept. |

Code that imports the model's `index.ts` or a `v<n>/index.ts` keeps working unchanged, because both still export every name they exported. The converter rewrites imports of the removed files to the file that now declares each name, and regenerates the barrels in `document-models/`. A string that names a removed file, such as a path passed to `join`, does not stop the conversion; the output lists each one as a note with its file and line, so you can check what it is used for. [How document models work](../02-document-models/01-how-document-models-work.md) explains the new layout.

## Convert subgraphs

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

After the conversion, the files are the model's only source. If the model is also a document in the Vetra drive, Vetra's codegen no longer regenerates it, because the model's files already declare its document type. Change the model in its files, as [Create a document model](../02-document-models/02-create-a-document-model.md) describes.
