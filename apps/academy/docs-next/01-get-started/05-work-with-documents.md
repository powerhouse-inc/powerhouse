---
title: Work with documents through `reactor-mcp`
description: Create, read and change documents and drives with the `reactor-mcp` tools, batch actions with `addActions`, read the result of each action, and read parts of a document model's schema. Read it before a coding agent creates or changes a document in Vetra.
---

# Work with documents through `reactor-mcp`

A coding agent creates, reads and changes documents and drives in Vetra through the `reactor-mcp` tools. The first tool call starts Vetra when it isn't running. See [Run the project](04-run-the-project.md).

## Tools

| Tool | Does |
| --- | --- |
| `getDocumentModels` | Lists the document types the reactor can create. |
| `getDocumentModelSchema` | Reads a document model's schema. Pass `compact: true` for the type, scope, and input of every action. |
| `getDrives` | Lists the drives. |
| `getDrive` | Reads a drive with its folders and files. |
| `getDocuments` | Lists the documents in a drive. |
| `getDocument` | Reads a document's header and state. |
| `createDocument` | Creates a document, in a drive when you pass `driveId`. |
| `addActions` | Applies a batch of actions to a document or drive. |
| `deleteDocument` | Deletes a document and removes it from its drive. |
| `addDrive` | Creates a drive from a `name`, with an optional `icon` and `preferredEditor`. |
| `deleteDrive` | Deletes a drive. |
| `getCodegenStatus` | Reads the status of Vetra Studio's code generation. See [Vetra Studio](06-vetra-studio.md). |
| `restartVetra` | Restarts the project's Vetra and returns its URLs. `ph mcp` adds this tool. |

## Rules

- Before you call `addActions` on a document type, call `getDocumentModelSchema` with `compact: true` for that type.
- `createDocument` assigns the document id. Never set one. Ids inside the state, such as the id of a line item, are part of the action input, so you choose them.
- Pass `driveId` to `createDocument` to add the document to a drive in the same call. You don't need a separate `ADD_FILE` action.
- Batch the actions for one document into one `addActions` call.
- Every tool that acts on an existing document or drive takes its id or slug as `documentId`.
- If an action's input fails validation, `addActions` applies none of the batch and lists each failed action. Fix those and resend the batch.
- Otherwise `addActions` returns a result per action. Fix and resend each action whose result has an `error`.

## Create a document

1. Call `getDocumentModels` and find the document type, such as `acme/invoice`.
2. Call `getDocumentModelSchema` with `{ "type": "acme/invoice", "compact": true }`. The result lists each action's `type`, `scope` and `input`, the input as a GraphQL definition, and the types the inputs use.
3. Call `getDrives` and pick the drive. In Vetra, put example documents in the Vetra Preview drive.
4. Call `createDocument`:

   ```json
   {
     "documentType": "acme/invoice",
     "name": "January invoice",
     "driveId": "vetra-preview-3f9a1c2b"
   }
   ```

   It returns the new `documentId`. Add `parentFolder` with a folder id to create the document in a folder of the drive.

## Change a document

Call `addActions` with the document and every action, in order:

```json
{
  "documentId": "<documentId>",
  "actions": [
    { "type": "ADD_LINE_ITEM", "input": { "id": "line-1", "description": "Design", "quantity": 2 } },
    { "type": "ADD_LINE_ITEM", "input": { "id": "line-2", "description": "Hosting", "quantity": 1 } }
  ]
}
```

Each action has a `type`, an `input` shaped by the operation's input schema, and an optional `scope`, which defaults to the operation's scope. Besides the operations of its document model, every document takes these actions:

- `SET_NAME`, with the input `{ "name": "<name>" }`
- `SET_PREFERRED_EDITOR`
- `UNDO` and `REDO`, with the input `{ "count": <n> }`
- `NOOP`

## Read the result of `addActions`

`addActions` returns one result per action, in input order. `success` is `false` when any result has an `error`:

```json
{
  "documentId": "<documentId>",
  "success": false,
  "results": [
    { "index": 0, "type": "ADD_LINE_ITEM", "scope": "global", "operationIndex": 4 },
    {
      "index": 1,
      "type": "ADD_LINE_ITEM",
      "scope": "global",
      "operationIndex": 5,
      "error": { "kind": "reducer-error", "message": "Line item line-2 exists." }
    }
  ]
}
```

| `error.kind` | Meaning |
| --- | --- |
| `reducer-error` | The reducer threw. The action is stored as an operation, and the rest of the batch applies. On a base-reducer 3 document, the default, the operation changes nothing, and the result has only `message`, unless the message is the error's name. On a base-reducer 2 document, `name` and `code` identify the error, and changes the reducer made before it threw stay. See [Operation errors](../02-document-models/05-operation-errors.md). |
| `denied` | A policy refused the action. The reactor refuses the whole batch. |
| `not-applied` | The reactor didn't write the action, for example because another action of the batch was denied. |

`addActions` validates every action before it applies any. If an action fails validation, it applies nothing and lists each failed action.

## Read a document

Call `getDocument` with the `documentId`. It returns the header and the `global` and `local` state, and shortens long arrays and strings. To read one part in full, pass a JSONPath `filter`, such as `$.global.lineItems[?(@.quantity > 1)]`.

`getDrive` takes a `filter` too. `$.global.nodes[?(@.kind=='file')]` lists the files of a drive.

## Read part of a document model's schema

Without options, `getDocumentModelSchema` returns the document model's name, description and latest version, and the operation names of each module. `compact: true` covers what `addActions` needs. To read one part instead, pass `type` with one of these options:

| Option | Returns |
| --- | --- |
| `operation` | One action's `name`, `module`, `scope`, `description`, input schema as GraphQL SDL, and `errors`, each with its `name`, `code` and `description`. Read them before you call `addActions` to learn why the operation can reject an action. For example, `{ "type": "acme/invoice", "operation": "ADD_LINE_ITEM" }`. An unknown name fails and lists the valid action types. |
| `state` | The state schema of `"global"` or `"local"`, as GraphQL SDL, with its `initialValue`. |
| `filter` | The match of a JSONPath over the latest specification, in `value`. `$.modules[*].name` lists the module names. |
| `definition` | With no other option, the summary plus the structured definition of a document model declared in code. Change that definition in the project's source, not through actions. |

`operation`, `state` and `filter` combine in one call. `compact` wins over the others.

## Read the server instructions

`reactor-mcp` sends its instructions to a coding agent when it connects, and serves the same text as the resource `reactor://instructions`. They name the main concepts and the rules for the tools, such as creating a document in a drive with `createDocument` and `driveId`. A coding agent that lists the server's resources can read it. `ph mcp` serves it without starting Vetra.

## Drives in Vetra

Vetra creates these drives for the project, where `<hash>` is derived from the project's path. `getDrives` lists them with the drives that plugins add, such as Workflows.

| Drive | Id | Holds |
| --- | --- | --- |
| Vetra | `vetra-<hash>` | Vetra Studio's source documents. See [Vetra Studio](06-vetra-studio.md). |
| Vetra Preview | `vetra-preview-<hash>` | Example documents, for trying the project's editors. |
| The project's drive, named after the project | slug `powerhouse` | The drive that `hosts/switchboard/host.js` declares. |

A project without `hosts/vetra/host.js` has no `powerhouse` drive, and `ph vetra --watch` creates its preview drive as `preview-<hash>`.
