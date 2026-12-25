---
title: Write documents over GraphQL
description: Create documents, apply actions with `execute` or `executeAsync`, follow a job with `jobStatus`, see whether an action was rejected, rename, delete and relate documents through Switchboard's reactor subgraph at `/graphql/r`. Read it when a client outside the project changes documents.
---

# Write documents over GraphQL

The mutations of the reactor subgraph at `/graphql/r` create and change documents of every document model. Send each request as a `POST` with a JSON body of `query` and `variables`. Each mutation checks the caller with Switchboard's authorization policy. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md). To read documents, see [Read documents over GraphQL](02-read-documents-over-graphql.md).

## Create a document

`createEmptyDocument` creates a document with the document model's initial state. With a drive as `parentIdOrSlug`, it also adds the document to the drive's root:

```graphql
mutation CreateInvoice($drive: String) {
  createEmptyDocument(documentType: "acme/invoice", parentIdOrSlug: $drive) {
    id
    name
  }
}
```

## Apply actions

`execute` applies actions to a document, waits until reads see them, and returns the document:

```graphql
mutation AddLineItem($id: String!, $actions: [ActionInput!]!) {
  execute(documentIdOrSlug: $id, actions: $actions) {
    id
    state
    revisionsList {
      scope
      revision
    }
  }
}
```

Each action in `actions` takes every field of `ActionInput`:

```json
{
  "id": "<documentId>",
  "actions": [
    {
      "id": "01a226bf-4900-7c51-9a7b-2e1d4f6a8b90",
      "type": "ADD_LINE_ITEM",
      "timestampUtcMs": "2026-11-29T10:00:00.000Z",
      "input": { "id": "line-1", "description": "Design", "quantity": 2 },
      "scope": "global"
    }
  ]
}
```

- `id` is unique per action. The reactor recognizes a repeated action by it.
- `timestampUtcMs` is an ISO 8601 date-time string.
- `input` follows the operation's input schema, and `scope` is the operation's scope. An action that names another scope is refused with a `BAD_USER_INPUT` error. The request then stores nothing and creates no job. The scope can't be checked while the document is still being created, before its model is loaded, or when the same `executeBatch` upgrades the document. The reactor then stores the action with an error, and it doesn't change the document.

On a base-reducer 3 document, the default for new documents, the reactor runs actions in order of `timestampUtcMs`, then `id`, not in list order. Actions with the same timestamp keep their list order only when their ids sort in that order. Successive `generateActionId()` calls from `document-model` return such ids.

On a base-reducer 3 document, the reactor refuses an `UNDO` or `REDO` action with `SubmittedUndoRefusedError` and stores nothing. See [Undo and redo](../03-documents-and-drives/06-undo-and-redo.md).

Leave out `context`. Switchboard signs an action that arrives without a signature. All actions of one call share one scope. `branch` defaults to `main`.

When a reducer rejects an action, `execute` still returns the document, with no GraphQL error. The deprecated `mutateDocument` does the same. To see the outcome, use `executeBatch`, or `executeAsync` and `jobStatus`. See [Read each action's outcome](#read-each-actions-outcome).

## Rename or delete a document

`renameDocument` and `setPreferredEditor` change the header. `deleteDocument` and `deleteDocuments` take `propagate: CASCADE` to delete the children too, or `ORPHAN` to keep them.

## Follow a job

`executeAsync` takes the same arguments as `execute` and returns the job as soon as it is submitted. A fast job can already be past `PENDING` in that reply, with `result` filled in. Read the job later with `jobStatus` until `status` is `READ_READY` or `FAILED`:

```graphql
query Job($jobId: String!) {
  jobStatus(jobId: $jobId) {
    status
    result
    error
    errorName
    completedAt
  }
}
```

`status` moves through `PENDING`, `RUNNING` and `WRITE_READY` to `READ_READY`, or to `FAILED` with `error` and `errorName`. Only `READ_READY` and `FAILED` are final. To be told instead of polling, subscribe to `jobChanges`. See [Subscribe to changes](04-subscribe-to-changes.md) and [How the reactor stores documents](../03-documents-and-drives/01-how-the-reactor-stores-documents.md).

`executeBatch` runs several jobs in the order their `dependsOn` keys set. It isn't a transaction: each job commits on its own.

## Read each action's outcome

A rejected action doesn't fail its job. The job ends as `READ_READY` with no `error`, and its `result` holds one outcome per action. `executeBatch` waits for its jobs and returns them, so one request applies actions and reports their outcomes:

```graphql
mutation AddLineItems($jobs: [ExecutionJobInput!]!) {
  executeBatch(jobs: $jobs) {
    jobs {
      key
      job {
        status
        result
        error
      }
    }
  }
}
```

```json
{
  "jobs": [
    {
      "key": "add",
      "documentIdOrSlug": "<documentId>",
      "scope": "global",
      "branch": "main",
      "actions": [
        {
          "id": "01a226bf-4900-7c51-9a7b-2e1d4f6a8b90",
          "type": "ADD_LINE_ITEM",
          "timestampUtcMs": "2026-11-29T10:00:00.000Z",
          "input": { "id": "line-1", "description": "Design", "quantity": 2 },
          "scope": "global"
        }
      ],
      "dependsOn": []
    }
  ]
}
```

When `line-1` exists, the job's `result` is:

```json
{
  "actions": [
    {
      "actionId": "01a226bf-4900-7c51-9a7b-2e1d4f6a8b90",
      "scope": "global",
      "index": 1,
      "kind": "reducer-error",
      "message": "Line item line-1 exists."
    }
  ],
  "allApplied": false
}
```

- `kind` is `applied` or `reducer-error`.
- On a base-reducer 2 document, the outcome of an error the model declares also has its `name` and `code`, such as `DuplicateLineItem` and `DUPLICATE_LINE_ITEM`. A base-reducer 3 document, the default for documents a reactor creates, reports only `message`. See [Operation errors](../02-document-models/05-operation-errors.md).
- The job's own `error` and `errorName` describe a job that failed, not a rejected action. An action that the document's policy denies fails its whole job: `status` is `FAILED`, `result` is `null`, `errorName` is `AuthorizationDeniedError`, and none of the job's actions are stored.

The generated subgraph of a document model returns a GraphQL error for a rejected action instead. See [Document model subgraphs](03-document-model-subgraphs.md#handle-a-rejected-action).

## Relate documents

`addRelationship`, `updateRelationship`, `removeRelationship` and `moveRelationship` change the relationships of a source document. Adding a relationship that exists changes nothing, its `metadata` included. To change the `metadata`, call `updateRelationship`. See [Relate documents](../03-documents-and-drives/04-relate-documents.md).
