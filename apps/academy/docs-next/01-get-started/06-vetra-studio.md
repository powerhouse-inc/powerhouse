---
title: Vetra Studio
description: How to start a module in code, choose installed document types in Vetra Studio, and check generation for an editor, drive app, or processor. Read it before you add specifications to a Vetra drive.
---

# Vetra Studio

`ph vetra` opens Vetra Studio. In the Vetra drive, **Specify** lets you create specifications for document editors, drive apps, subgraphs, processors, and agents. The document editor and drive app forms list the document types installed in the reactor.

Define a document model in your project's TypeScript files. [Create a document model](../02-document-models/02-create-a-document-model.md) shows how to scaffold the model and its editor.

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

A coding agent can use `reactor-mcp` to create these specifications. A host with an active generator can write code from them.

| Document type | Writes | Generates when |
| --- | --- | --- |
| `powerhouse/document-editor` | An editor in `editors/<name>/` | The editor has a name, at least one document type, and the status `CONFIRMED`. |
| `powerhouse/app` | A drive app in `editors/<name>/` | The drive app has a name and the status `CONFIRMED`. |
| `powerhouse/processor` | A processor in `processors/<name>/` | The processor has a name, a type, document types, processor apps, and the status `CONFIRMED`. |

## Create an editor, drive app, or processor in Vetra Studio

Use [the document tools](05-work-with-documents.md) to fill in the specification. Check `getCodegenStatus` first. If `active` is `false`, run `ph generate` to create the files.

1. Call `getDrives` and find the Vetra drive.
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

`active` is `false` when no code generation runs on the reactor.
