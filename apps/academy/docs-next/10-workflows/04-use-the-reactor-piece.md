---
title: Use the reactor piece
description: Read, create and change documents in a workflow with the Powerhouse Reactor piece, start a run on a document event, bind the reactor connection those blocks need, and see whose access a run has. Read it when a workflow works with the documents of its Switchboard.
---

# Use the reactor piece

The Powerhouse Reactor piece, `@powerhousedao/piece-reactor`, reads and writes the documents of the Switchboard that runs the workflow. Every Switchboard with workflows on has it. A workflow that copies a record from a service into a document needs two steps: the service's action, then `document-create` or `document-dispatch` with an expression that reads the first step's output.

## The actions

| Action | Access | What it does | Output |
| --- | --- | --- | --- |
| `document-get` | read | Reads a document by `documentId`. | `header` and `state` |
| `document-find` | read | Lists documents by `documentType`, drive (`parentId`) and `name`. It can also match one state field (`matchPath`, `matchValue`) and include the state (`includeState`). It takes `limit` and `cursor`. | `results`, and `nextCursor` when more remain |
| `document-create` | write | Creates a document of `documentType`, with an optional `name`, drive (`parentId`) and `folderId`. It can dispatch actions right after the create. | `documentId`, `documentType`, `branch` and `revision` |
| `document-dispatch` | write | Dispatches actions to a document by `documentId`. `allowedActions` limits the action types it accepts. | `documentId`, `documentType`, `branch` and `revision` |
| `document-schema` | read | The state schema and the actions of a document type, or of one action. | `documentType`, `name`, `stateSchema` and `actions` |
| `document-types` | read | The document models of the Switchboard. | `count` and `types` |
| `index-query` | read | Runs a GraphQL query on one of the Switchboard's subgraphs, by its name, as the run's user. It refuses a mutation. | The query's `data` |

`document-create` and `document-dispatch` take one action in their form, as **Type** and **Input**, or a list in **Action list (JSON)**:

```json
[{ "type": "SET_STATUS", "input": { "status": "PAID" } }]
```

A field of either form can be an expression, such as `{{steps.create.output.documentId}}` for the document id. When the ids or the JSON come from an AI step's text, set the advanced **Parse** field to extract them. **Exact**, the default, takes them as written.

## The triggers

The Switchboard matches these triggers against each operation it stores, so they fire without a poll:

| Trigger | Fires when | Filters |
| --- | --- | --- |
| `document-event` | An operation lands in a document's `global` or `document` scope. Operations in the `local` scope don't fire it. | `documentType`, `documentId`, `actionType`. Each is optional. |
| `document-created` | A document is added to a drive. | `documentType`, `driveId` |
| `document-deleted` | A document is removed from a drive. | `documentType`, `driveId` |

The payload of `document-event` holds `documentId`, `documentType`, `branch`, `scope`, `action` (`type` and `input`) and `operation` (`index` and `timestampUtcMs`). The payload of the other two holds `documentId`, `documentType`, `name`, `driveId`, `parentId` and `operation`. A later step reads them as `{{trigger.payload.documentId}}`.

## Bind a reactor connection

Each block of this piece declares reactor access, so each step and trigger that uses one names a reactor connection: a `powerhouse/connection` document with the auth type `REACTOR`. Without one, the step fails with `This step needs reactor access; bind a reactor connection`.

In Workflow Studio, the **Reactor connection** field of the step lists the reactor connections, and **New reactor connection** creates one. A reactor connection holds no secret. Its `config` is `{ "endpoint": "local" }`, and `"access": "read"` limits it to reads.

## Whose access a run has

The reactor piece's calls act as the run's user: the user who signed the latest publish of the workflow. The Switchboard checks each read and write against that user's access to the document, as it does for a request.

When the Switchboard enforces document permissions, a workflow published unsigned, or signed by the Switchboard itself, gets no reactor access. Its steps fail with a message that says to publish it signed in, and Workflow Studio shows **Sign in to publish** instead of **Publish**. For how Switchboard checks a caller, see [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

A write the user may not make throws `ReactorAccessDeniedError`, and Switchboard submits nothing.

## Read your own index

A relational processor and a subgraph give the project an index of its documents. The `index-query` action reads it by the subgraph's name, such as `todo-search`, with the Switchboard's own permission rules. See [Serve processor data from a subgraph](../06-subgraphs/05-serve-processor-data.md).

To read or write documents from a piece of your own, declare `requireReactor` on its action. See [Add actions and triggers to a piece](06-add-actions-and-triggers.md#read-and-write-documents).
