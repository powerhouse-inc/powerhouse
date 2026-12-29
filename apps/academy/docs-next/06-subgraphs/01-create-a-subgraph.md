---
title: Create a subgraph
description: Scaffold a subgraph with `ph generate subgraph --name`, see the files it writes and where Switchboard serves it, and choose a name Switchboard accepts. Read it when a project needs GraphQL queries or mutations of its own.
---

# Create a subgraph

A subgraph adds GraphQL queries and mutations to Switchboard. Every document model already has a subgraph of its own. Write one for what those don't serve, such as reading a processor's tables or acting on several documents in one mutation.

## Choose a name

`ph generate subgraph` turns the name into kebab case, so `--name "Todo Search"` gives `todo-search`. That name is the directory, the route, and the name Switchboard checks.

Switchboard refuses a subgraph whose name another subgraph holds. `ph generate subgraph --name` checks the name of a new subgraph first. It writes nothing when the kebab-case name is one of these:

- A core subgraph: `analytics`, `system`, `r`, `inspection`, `inspection-admin` or `auth`.
- The subgraph of a document model that every Switchboard loads: `document-drive`, `document-model`, `reactor-drive` or `reactor-group`.
- The subgraph of a document model in the project. It has the model's name in kebab case, such as `todo-list` for a `TodoList` model.

The error names the holder and suggests a free name:

```text
Subgraph name "todo-list" is already used by the document model "Todo List", so Switchboard would refuse to serve this subgraph. Choose another name, such as "todo-list-api". To create it anyway, pass --force.
```

With `--force`, the command writes the subgraph and prints a warning. Switchboard doesn't serve the subgraph until you rename it or the document model.

The command skips a document model that fails to load. After you generate the subgraph, run `ph model check`. It reports `PH-SG-NAME-RESERVED` for a subgraph that has the name of a built-in subgraph or of a document model's subgraph.

## Generate the subgraph

1. Run the command from the project root:

   ```sh
   ph generate subgraph --name "Todo Search"
   ```

2. Check that `subgraphs/todo-search/` holds `index.ts` and `schema.ts`.
3. Write the schema and resolvers in those files. See [Define a subgraph's schema](02-define-the-schema.md).

The command adds `@powerhousedao/reactor-api` to `peerDependencies` and `devDependencies` in `package.json` when it is missing, and installs it. To skip the install, add `--skip-install`.

## What the command writes

| Path | Contents | Owner |
| --- | --- | --- |
| `subgraphs/todo-search/index.ts` | `TodoSearchSubgraph`, a class that extends `Subgraph`, with `static subgraphName = "todo-search"` and `static getSchema` | You |
| `subgraphs/todo-search/schema.ts` | The subgraph's types, as `ph` descriptors | You |
| `subgraphs/index.ts` | `export * as TodoSearchSubgraph from "./todo-search/index.js";` | Codegen |
| `powerhouse.manifest.json` | `{ "id": "todo-search", "name": "todo-search" }` in `subgraphs` | Codegen |

Codegen writes `index.ts` and `schema.ts` once. It never regenerates them, so every change after that is yours.

The scaffold serves one query, `todoSearchExample(driveId: String!): TodoSearchExample!`, which returns the drive id and the message `"example"`. Replace it with your own entries.

Keep `subgraphName` a string literal in `index.ts`. Codegen reads it there to register the subgraph.

## Find it in Switchboard

When the project runs (see [Run the project](../01-get-started/04-run-the-project.md)), Switchboard logs the registration:

```text
Registered /graphql/todo-search subgraph.
```

Switchboard serves the subgraph at `/graphql/todo-search`, and merges it into the supergraph at `/graphql`. While Vetra runs, `switchboardUrl` in `.ph/vetra-runtime.json` is the supergraph's URL, such as `http://localhost:4127/graphql`. The subgraph's URL adds `/todo-search`. To check the scaffold, send this query to either URL:

```graphql
query {
  todoSearchExample(driveId: "my-drive") {
    driveId
    message
  }
}
```

## Run codegen again for an existing subgraph

- `ph generate subgraph --name "Todo Search"` on an existing `subgraphs/todo-search/` keeps your files and registers the subgraph again. When `index.ts` is missing, it writes the missing scaffold files first.
- `ph generate subgraph --dir todo-search` registers the subgraph in that directory again. Run it after you write a subgraph by hand or move its directory.
- `ph generate subgraph --all` does the same for every directory in `subgraphs/`.

These commands refuse a [legacy subgraph](../13-legacy-and-migration/03-legacy-subgraphs.md), a class that extends `BaseSubgraph` but not `Subgraph`. Convert it with `ph migrate --subgraphs` first.

Run `ph generate subgraph --help` for every option.
