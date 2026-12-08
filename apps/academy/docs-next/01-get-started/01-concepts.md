---
title: Concepts
description: What document models, documents, actions, operations, drives, editors, drive apps, subgraphs, processors, the reactor, Connect, Switchboard, Vetra and `reactor-mcp` are, and how they fit together. Read it first, or when a term on another page is unclear.
---

# Concepts

A Powerhouse project is a package of document models and the code around them: editors, drive apps, subgraphs, and processors. Documents change only through actions, which a reactor applies and stores as operations. Connect shows the documents, Switchboard serves them over GraphQL and `reactor-mcp`, and Vetra runs both while you develop.

## How the parts fit

1. A document model defines a document type: its state and the operations that change it.
2. A document holds data of one document model's type. You change it by dispatching actions.
3. A reactor stores documents. It applies each action with the document model's reducer, and appends the applied action to the document's history as an operation.
4. A drive is a document that holds other documents in folders. Reactors sync drives with each other.
5. Connect opens a drive in a drive app and each document in its editor.
6. Switchboard runs a reactor on a server. It serves the project's subgraphs over GraphQL, runs its processors, and serves `reactor-mcp` to coding agents.
7. Vetra runs a Switchboard and a Connect that load the project's code while you develop it.

`ph init` creates the project. `ph build` turns it into a package that Connect and Switchboard load. See [Create a project](02-create-a-project.md).

## Documents and changes

- **Document model**: a document type. It declares the state schema, the operations grouped in modules, and a reducer for each operation. You declare one with `defineDocumentModel` in `document-models/<name>/`. Its type id has the form `<organization>/<name>`, such as `acme/invoice`. See [How document models work](../02-document-models/01-how-document-models-work.md).
- **Document**: the data of one document model's type, with an id, a header, and a state. It changes only through actions. See [Work with documents](05-work-with-documents.md).
- **Scope**: a part of a document's state. `global` state is shared with everyone who can open the document. `local` state is private to each user. See [Define the state](../02-document-models/03-define-the-state.md).
- **Action**: a request to change a document. It has a type, such as `ADD_LINE_ITEM`, an input, and a scope. Editors, subgraphs, and the `reactor-mcp` tool `addActions` dispatch actions.
- **Operation**: an action the reactor applied, stored with its index and timestamp in the document's history. An action its reducer rejects is still stored, as an operation that changes nothing. See [Operation errors](../02-document-models/05-operation-errors.md).
- **Reducer**: the function that applies an action to the state. Reducers are pure and synchronous, so ids, dates and random values come from the action input. See [Add operations](../02-document-models/04-add-operations.md).
- **Module**: a named group of related operations in a document model, in `document-models/<name>/v<n>/modules/`.

## Storage and sync

- **Drive**: a document of type `powerhouse/document-drive` that holds documents and folders. See [Work with documents](05-work-with-documents.md).
- **Reactor**: the store of documents. It applies actions as operations and syncs drives with other reactors. Switchboard runs a reactor. Connect runs its own in the browser, or reads and writes through a Switchboard's reactor.
- **Write path**: the route an action takes to become an operation. The reactor queues it as a job, the job executor applies it with the reducer, and the operation store saves the operation. See [How the reactor stores documents](../03-documents-and-drives/01-how-the-reactor-stores-documents.md).
- **Read model**: data the reactor builds from stored operations to answer reads, so a read never replays operations. `document-view` holds each document's current state, and `document-indexer` holds the relationships between documents. A processor is a read model you write. See [How the reactor stores documents](../03-documents-and-drives/01-how-the-reactor-stores-documents.md).
- **Attachment**: a file, such as an image or a PDF, that a document refers to by a content-addressed ref of the form `attachment://v<n>:<hash>`. The file's bytes stay out of the operations. See [How attachments work](../09-attachments/01-how-attachments-work.md).

## Code you write

- **Editor**: a React component that shows a document and dispatches actions to change it. `ph generate document-model --name` writes one with each new document model. See [Create an editor](../04-editors/01-create-an-editor.md).
- **Drive app**: the view Connect shows for a drive: its own listing, forms, and tools around the open document. See [Create a drive app](../05-drive-apps/01-create-a-drive-app.md).
- **Subgraph**: a GraphQL schema and its resolvers, which Switchboard serves. You write one as a class that extends `Subgraph`. See [Create a subgraph](../06-subgraphs/01-create-a-subgraph.md).
- **Processor**: code that receives the operations of documents and builds data from them. A relational processor writes to database tables. An analytics processor writes analytics data. See [How processors work](../07-processors/01-how-processors-work.md).

`ph generate <kind> --name <name>` writes the first version of each of these. From then on the files are yours.

## Applications

- **Connect**: the browser app that shows drives and documents. It opens a drive in its drive app and a document in its editor. See [How Connect is customized](../08-connect/01-how-connect-is-customized.md).
- **Switchboard**: the Node.js server that runs a reactor. It serves GraphQL, with the project's subgraphs, and `reactor-mcp` at `/mcp`. See [Run the project](04-run-the-project.md).
- **Vetra**: the local development environment that `ph vetra` starts: a Switchboard and Vetra Studio, both loading the project's code. See [Run the project](04-run-the-project.md).
- **Vetra Studio**: the Connect that Vetra runs. Its Vetra drive holds source documents, from which Vetra can write code. See [Vetra Studio](06-vetra-studio.md).
- **Host**: an application the project runs, declared in `hosts/<host>/host.js`: `vetra`, `connect`, `switchboard` and others. `ph run <host>` starts one. See [How hosts work](../11-hosts/01-how-hosts-work.md).
- **Workflow**: a `powerhouse/workflow` document whose steps Switchboard runs when its trigger fires, such as a document change, a schedule, or a webhook. Each step calls an action of a piece. See [How workflows work](../10-workflows/01-how-workflows-work.md).

## Agents

- **`reactor-mcp`**: the MCP server that gives a coding agent tools to read and change documents and drives. `ph init` configures it in the project. See [Work with documents](05-work-with-documents.md).
- **Coding agent**: a tool such as Claude Code, Cursor or Gemini CLI that works in the project. The project's `AGENTS.md` points it at these docs, and `reactor-mcp` gives it access to Vetra's documents.

## Legacy document models and legacy subgraphs

A project can hold legacy document models and legacy subgraphs, written before 6.3 or generated by Vetra Studio. Only the pages in [Legacy and migration](../13-legacy-and-migration/01-legacy-code.md) describe them.
