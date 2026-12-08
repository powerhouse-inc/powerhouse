---
title: Vetra Studio
description: How Vetra Studio writes code from source documents in the Vetra drive, which document types it reads, and how to confirm an editor, drive app or processor and follow code generation with `getCodegenStatus`. Read it before you add documents to the Vetra drive.
---

# Vetra Studio

Vetra Studio is the Connect that `ph vetra` starts. Besides the project's drives, it shows the Vetra drive. Each source document in the Vetra drive describes one module of the project, and Vetra's code generation writes the module's code into the project when the document changes. In a browser, Vetra Studio opens the Vetra drive in its own drive app, where you edit the same documents.

Vetra Studio reads and writes the drives of the local Switchboard, so a drive you create in Studio is a drive on that Switchboard, and `reactor-mcp` sees it. Studio doesn't do this when it uses a remote drive, from `ph vetra --remote-drive` or the project's `vetra.driveUrl`, or when the project sets `connect.instance.multiReactor`.

:::warning
A document model or subgraph that Vetra Studio generates is a legacy document model or a legacy subgraph. To start a new module, run `ph generate <kind> --name <name>` instead. See [Legacy code](../13-legacy-and-migration/01-legacy-code.md).
:::

## Start a module with `ph generate`

`ph generate` writes a module in the current form, once. After that you change its files.

| Module | Command |
| --- | --- |
| Document model, with its editor | `ph generate document-model --name <name>` |
| Editor | `ph generate editor --name <name> --document-type <type>` |
| Drive app | `ph generate app --name <name>` |
| Processor | `ph generate processor --name <name>` |
| Subgraph | `ph generate subgraph --name <name>` |

See [Project layout](03-project-layout.md) for where each module lives, and the pages of each module for its options.

## Source documents

Code generation reads these document types in the Vetra drive, `vetra-<hash>`:

| Document type | Writes | Generates when |
| --- | --- | --- |
| `powerhouse/document-model` | A legacy document model in `document-models/<name>/` | The document model is valid. It generates again after every change. |
| `powerhouse/document-editor` | An editor in `editors/<name>/` | The editor has a name, at least one document type, and the status `CONFIRMED`. |
| `powerhouse/app` | A drive app in `editors/<name>/` | The drive app has a name and the status `CONFIRMED`. |
| `powerhouse/processor` | A processor in `processors/<name>/` | The processor has a name, a type, document types, processor apps, and the status `CONFIRMED`. |
| `powerhouse/subgraph` | A legacy subgraph in `subgraphs/<name>/` | The subgraph has a name and the status `CONFIRMED`. |
| `powerhouse/package` | `name`, `category`, `description` and `publisher` in `powerhouse.manifest.json` | The document changes. |

Code generation also saves a copy of each source document in `backup-documents/`.

## Create an editor, drive app, or processor in Vetra Studio

A `powerhouse/document-model` or `powerhouse/subgraph` source document gives a [legacy document model or legacy subgraph](../13-legacy-and-migration/01-legacy-code.md), so start those with `ph generate document-model --name <name>` or `ph generate subgraph --name <name>` instead.

A coding agent creates an editor, drive app or processor through `reactor-mcp`. See [Work with documents](05-work-with-documents.md).

1. Call `getDrives` and find the Vetra drive, `vetra-<hash>`.
2. Call `getDocumentModelSchema` with `compact: true` and the source document type: `powerhouse/document-editor`, `powerhouse/app` or `powerhouse/processor`.
3. Call `createDocument` with that `documentType` and the Vetra drive as `driveId`.
4. Call `addActions` to fill in what the preceding table requires.
5. Confirm the document. Send `SET_EDITOR_STATUS`, `SET_APP_STATUS` or `SET_PROCESSOR_STATUS` with the input `{ "status": "CONFIRMED" }`. Code generation writes nothing for a document whose status is `DRAFT`.
6. Call `getCodegenStatus` with the document's `documentId` and `waitSeconds: 60`.
7. If the status is `failed` or `skipped`, fix what its `message` names and go back to step 4.

Once the status is `done`, the generated files are in the project. `files` lists them.

## Follow code generation

`getCodegenStatus` returns one status per source document. Without `documentId`, it returns every one.

| State | Meaning |
| --- | --- |
| `queued` | Waiting for the changes to settle, or for another job. |
| `running` | Writing code. |
| `waiting-for-install` | A dependency install runs first. |
| `done` | The code is written. |
| `failed` | Generation threw. `message` says why. |
| `skipped` | Nothing was generated. `message` says why, such as a `DRAFT` status. |

`waitSeconds`, up to 60, waits until the job is `done`, `failed` or `skipped`. `settled` is `true` when every listed job has ended. `loadFailures` lists project code that Vetra couldn't load, such as generated code that throws on import.

`active` is `false` when no code generation runs on the reactor. `ph vetra` runs it.
