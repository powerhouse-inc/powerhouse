---
title: Powerhouse docs
description: How to build a Powerhouse project, with document models, editors, drive apps, subgraphs, processors, Connect, attachments, workflows, and hosts. Start here.
---

# Powerhouse docs

These docs match the Powerhouse version installed in this project. Where they disagree with what you know about Powerhouse, or with older code in the project, follow the docs.

A Powerhouse project is a package of document models and the code around them. Editors and drive apps run in Connect. Subgraphs, processors, and workflows run in Switchboard. Each application the project runs is a host in `hosts/`. `ph init` creates the project, and `ph vetra` runs it for development.

## Sections

| Section | Read it to |
| --- | --- |
| [Get started](01-get-started/01-concepts.md) | Learn the concepts, create and run a project, work with documents through `reactor-mcp`, and check your work. |
| [Document models](02-document-models/01-how-document-models-work.md) | Create a document model and change its state, operations, errors, tests, and versions. |
| [Documents and drives](03-documents-and-drives/01-how-the-reactor-stores-documents.md) | Learn how the reactor writes and reads documents, and work with documents and drives in code: the reactor client, drive nodes, relationships, deletion, undo and redo, sync, and import and export. |
| [Editors](04-editors/01-create-an-editor.md) | Create an editor for a document model and build its UI. |
| [Drive apps](05-drive-apps/01-create-a-drive-app.md) | Create a drive app, the view Connect shows for a drive. |
| [Subgraphs](06-subgraphs/01-create-a-subgraph.md) | Add GraphQL queries and mutations to Switchboard. |
| [Processors](07-processors/01-how-processors-work.md) | Build tables or analytics from the operations of documents. |
| [Connect](08-connect/01-how-connect-is-customized.md) | Change Connect: pages, layout, modals, theme, and configuration. |
| [Attachments](09-attachments/01-how-attachments-work.md) | Store files in documents: declare an attachment field, upload and show files in an editor, read them on the server, and choose where Switchboard stores them. |
| [Workflows](10-workflows/01-how-workflows-work.md) | Automate work with workflows, use the reactor piece, and write your own pieces with actions and triggers. |
| [Hosts](11-hosts/01-how-hosts-work.md) | Run the project's applications as hosts, and configure, deploy, and monitor Switchboard. |
| [Switchboard API](12-switchboard-api/01-switchboard-endpoints.md) | Call Switchboard from a client: its endpoints, documents over GraphQL, document model subgraphs, subscriptions, and package installs. |
| [Legacy and migration](13-legacy-and-migration/01-legacy-code.md) | Work on legacy document models and legacy subgraphs, and convert them to the current form. |

## Conventions

- Paths are relative to the project root, and commands run from there.
- `ph` is the Powerhouse CLI. Without a global install, run the project's copy through its package manager, such as `pnpm exec ph-cli` or `npx ph-cli`. [Create a project](01-get-started/02-create-a-project.md) lists the command for each package manager.
- Pages name the flags a task needs. `ph <command> --help` prints every flag of a command.
- Every page outside [Legacy and migration](13-legacy-and-migration/01-legacy-code.md) describes the current form: document models declared with `defineDocumentModel`, subgraphs that extend the `Subgraph` class, and code scaffolded with `ph generate <kind> --name`.
