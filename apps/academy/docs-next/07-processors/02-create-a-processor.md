---
title: Create a processor
description: Scaffold a relational or analytics processor with `ph generate processor`, see the files it writes and which are yours, set a record's `startFrom`, `replayState`, and `id`, use the host module, and change later where it runs, its document types, its name, or its type. Read it when a project needs a read model or analytics built from documents.
---

# Create a processor

`ph generate processor` writes a processor's files under `processors/<name>/` and registers it in Switchboard, Connect, or both. Your work is the code inside those files. See [How processors work](01-how-processors-work.md) to choose the type and where it runs.

## Generate the processor

1. Check `processors/` for a processor with the same purpose. Change that one instead of adding a second.
2. Run the command from the project root:

   ```sh
   ph generate processor --name "Todo Index" --type relationalDb --document-types acme/todo-list --apps switchboard
   ```

3. Write the processor. See [Build a relational processor](03-relational-processors.md) or [Build an analytics processor](04-analytics-processors.md).

| Option | Values | Default |
| --- | --- | --- |
| `--name`, `-n` | The processor's name. The directory is its kebab case, `todo-index`, and the class is its Pascal case, `TodoIndex`. | None |
| `--type` | `relationalDb` or `analytics`. | `analytics` |
| `--document-types`, `-t` | The document types the processor receives. Repeat the option or separate the types with commas. | None: the processor receives every document type. |
| `--apps` | Where the processor runs: `switchboard`, `connect`, or `switchboard,connect`. | `switchboard,connect` |
| `--skip-install` | Don't install the dependencies the command adds. | Off |

Run `ph generate processor --help` for every option.

The command adds the dependency of the processor's type to `package.json` when it is missing, and installs it: `kysely` for a relational processor, `@powerhousedao/analytics-engine-core` for an analytics processor.

## What the command writes

A relational processor gets these files:

| Path | Contents | Owner |
| --- | --- | --- |
| `processors/todo-index/processor.ts` | The `TodoIndex` class and its `onOperations`. | You |
| `processors/todo-index/factory.ts` | `todoIndexFactoryBuilder`: opens the drive's namespace, sets the filter, builds the processor, and runs the migration. | You |
| `processors/todo-index/migrations.ts` | `up` and `down`, which create and drop the tables. | You |
| `processors/todo-index/schema.ts` | The table types. `ph generate migration-file` rewrites it. | You |
| `processors/todo-index/processor.test.ts` | A starter test. Codegen writes it only with a new `processor.ts`. | You |
| `processors/todo-index/index.ts` | Re-exports `factory.js` and `processor.js`. Don't edit it. | Codegen |

An analytics processor gets `processor.ts`, `factory.ts` and `index.ts`.

Codegen writes each file in `processors/todo-index/` once, when it is missing. It never rewrites a file that exists.

The command also changes these files, which codegen owns:

| Path | Change |
| --- | --- |
| `processors/switchboard.ts`, `processors/connect.ts` | For each value of `--apps`, the matching file gets an import of `todoIndexFactoryBuilder` from `processors/todo-index`, and an entry in its `processorFactoryBuilders` array. Codegen never removes an entry. |
| `powerhouse.manifest.json` | `{ "name": "Todo Index", "id": "todo-index" }` in `processors`. |

`processors/factory.ts` and `processors/index.ts` belong to codegen too. `ph migrate` overwrites them.

## Set the record's options

The factory returns one record per processor. A record has these fields:

| Field | Value | Default |
| --- | --- | --- |
| `processor` | The processor instance. | Required |
| `filter` | The operations it receives. See [Filter operations](05-filter-operations.md). | Required |
| `startFrom` | `"beginning"` replays the history that exists. `"current"` starts with the operations that come after it. | `"beginning"` |
| `replayState` | The state a replayed operation carries: `"latest"`, `"collapse"`, `"exact"` or `"operations"`. | `"latest"` |
| `id` | The name the host gives the processor in logs and the inspection API. | The class name |

[How processors work](01-how-processors-work.md) explains `startFrom` and `replayState`.

The host keeps each processor's cursor by the record's position in the array the factory returns. Keep the order of the records. To key cursors by `id` instead, set `REACTOR_LEGACY_PROCESSOR_IDS=false` on Switchboard. Without an `id`, the key is the processor's namespace, else its class name.

:::warning
Switching the keys on a Switchboard that already ran the processors deletes their cursors under the old keys. Each processor then starts over from its `startFrom`.
:::

```ts
// processors/todo-index/factory.ts, the return of the factory
return [
  {
    processor,
    filter,
    startFrom: "current",
    replayState: "operations",
  },
];
```

## Use the host module

The factory builder receives the host module as `module`. Besides the databases and `module.dispatch`, it has:

- `module.getReadModel("document-view")`: the documents' current state. It has `get`, `getMany`, `getByIdOrSlug`, `findByType`, `exists` and `resolveSlug`.
- `module.getReadModel("document-indexer")`: the relationships between documents. It has `getOutgoing`, `getIncoming`, `hasRelationship`, `findPath` and `findAncestors`. A drive's link to its documents, and a folder's link to its files, have the type `"child"`.
- `module.http`: the package's HTTP routes and webhooks, in Switchboard only. See [Add HTTP routes and webhooks](../06-subgraphs/06-add-http-routes-and-webhooks.md).
- `module.attachments`: the attachment client. See [Read attachments on the server](../09-attachments/04-read-attachments-on-the-server.md).
- `module.host`: the host's identity in Switchboard. `key` is the host's own `did:key`. `address` is the address the host is signed in as, or `null`. `requiresPerson` is `true` when the authorization policy isn't `OPEN`. `module.host` is `undefined` in Connect.

The read models are what the reactor serves documents from. See [How the reactor stores documents](../03-documents-and-drives/01-how-the-reactor-stores-documents.md). To use one in `onOperations`, get it in the factory and pass it to the processor's constructor:

```ts
// processors/todo-index/factory.ts, in the factory
const documents = module.getReadModel("document-view");
```

## Change the processor later

The options shape the first scaffold. After that, change the code:

- Document types: edit the `documentType` array in the filter in `processors/todo-index/factory.ts`. See [Filter operations](05-filter-operations.md).
- Where it runs: to run it in Connect too, import `todoIndexFactoryBuilder` in `processors/connect.ts` and add it to `processorFactoryBuilders`, as `processors/switchboard.ts` does. Do the reverse for Switchboard. To stop it running in one of them, delete that import and that entry from its file.
- Name: generating under a new name writes a second directory. Move your code there, then delete the old directory and its entries in `processors/switchboard.ts` and `processors/connect.ts`.
- Type: delete the directory and its entries, then generate the processor again with the other `--type`.

## Run codegen again

`ph generate processor --dir todo-index` runs codegen again for one directory. `--all` does it for every directory in `processors/`. `ph generate all` and `ph migrate` do it too. Each run writes the files that are missing and registers the processor again.

These runs read the processor back from its files, so keep these parts intact:

- Where it runs: the entries in `processors/switchboard.ts` and `processors/connect.ts`. A processor in neither file is registered in `processors/switchboard.ts`.
- The type: the import of `RelationalDbProcessor` or `IAnalyticsStore` in `processor.ts`.
- The document types: the `documentType` array of string literals in `factory.ts`.

Codegen leaves alone a directory in `processors/` that has files but no `processor.ts`, when none of its files imports `./processor`. It also leaves its registrations and its manifest entry alone.
