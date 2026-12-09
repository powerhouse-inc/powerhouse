# Writing these docs

These pages document how to build a Powerhouse project: document models, editors, drive apps, subgraphs, processors, Connect, attachments, workflows, hosts and Switchboard's API. The `@powerhousedao/ph-cli` build copies them into `dist/docs/`, so every project reads the pages that match its installed version. The project's `AGENTS.md` points coding agents at that copy. The Academy site doesn't serve this folder yet; to preview it, run `ACADEMY_DOCS_NEXT=true pnpm dev` in `apps/academy` and open "Docs next". Once the section is complete, it replaces the current Academy docs.

The build skips files and folders whose names start with `_`, so this page doesn't ship.

## Readers

Write for a developer or a coding agent who is working in a project made by `ph init` and wants one thing done or explained. They search with the words of the task: "add an operation", "read a document in a resolver", "change the sidebar". They read one page, not the section.

## Pages

- Each page covers one task, one concept, or one piece of reference. Split a page that answers two questions.
- Keep a page under about 150 lines. Split it at about 250.
- Pick one mode per page: how-to (steps to a goal), reference (facts to look up), or explanation (how something works and why). Only `01-get-started/` has tutorial steps.
- Start with the answer. The first sentence after the title says what the page does or what is true. No "This page describes".
- Name how-to pages and headings by the task, as a verb phrase: "Add an operation". Name reference and explanation pages by the thing: "State schema builders", "How processors receive operations".
- Put the words a reader would search for in the title, the description, and the headings.

## Files

- Plain Markdown, `.md`. Docusaurus admonitions are fine: `:::note`, `:::tip`, `:::warning`. No MDX: no `import`, no JSX components, no HTML tags such as `<details>` or `<Tabs>`. Agents read these files as raw text.
- Name files and folders `NN-kebab-name.md` and `NN-kebab-name/`. The number orders the sidebar and the generated index. Don't renumber a file without fixing the links to it.
- The Academy sidebar and the generated index name a folder without its number, such as "Get started" for `01-get-started/`. In a page, refer to a section the same way and link its first page, as in `[Get started](01-get-started/01-concepts.md)`; don't write the folder name, which the Academy shows to people as is.
- Every page starts with this frontmatter:

```markdown
---
title: Add an operation
description: Declare an operation in a module, with its input, errors and reducer. Read it when a document model needs a new action.
---

# Add an operation
```

- `title` is the page's name. `description` says what the page covers and when to read it, in one or two sentences. The generated index shows it next to the title, so it must make sense in a list.
- Both are YAML strings. Quote a value that contains `: ` or starts with a backtick or `[`. Neither holds a link, because the index lists them from another folder.
- One `#` heading, equal to `title`. No skipped heading levels.

## Links

- Link to another page with a relative file path: `[Add an operation](../02-document-models/04-add-operations.md)`. The path works on the site and in `node_modules`.
- Link outside this section with a full `https://` URL. Never use site paths such as `/academy/...`.
- Don't link to monorepo source files. Readers have the installed packages, not this repository. Name the import or the file in the reader's project instead: `document-models/<name>/v1/definition.ts`.
- Link text names the target: the page title or a short description. Never "here".

## Code

- Write paths relative to the project root. Commands run from the project root.
- Write commands as `ph <command>`. A project without a global `ph` runs the project's copy through its package manager; `index.md` and `01-get-started/02-create-a-project.md` say how, and no other page repeats it.
- Examples use the public API of the installed packages, imported from their public entry points. No deprecated names.
- Format examples as the project's formatter does: two-space indent, double quotes, semicolons, `.js` extensions on relative imports.
- An example that names a file shows the path in a comment on its first line: `// document-models/invoice/v1/modules/line-items.ts`.

## Current and legacy

- The current form: document models declared with `defineDocumentModel`, subgraphs that extend the `Subgraph` class, and modules scaffolded with `ph generate <kind> --name`.
- Legacy document models (a `<name>.json` spec, `gen/`, `src/reducers/`) and legacy subgraphs (a class that extends `BaseSubgraph`) live in `13-legacy-and-migration/` only. Other pages mention them in one sentence at most, with a link there.
- Say "legacy document model" and "legacy subgraph", never bare "legacy".

## Terms

Call each thing by one name. Vale flags the phrases in the "Checked" column, and `pnpm vale:rules` generates the `Powerhouse.Terms` rule from that column only. List a phrase there only when it has no correct use in these pages. The other "Not" words also have a plain sense, such as "file", "schema", "the UI" of an editor, or "on the server", so they stay guidance.

| Use | Not | Checked |
| --- | --- | --- |
| document model | model type, doc model, schema | `model type`, `doc model` |
| document | file, instance (in prose) | |
| action, then operation | event, command. An action is what you dispatch; an operation is an applied action in the document's history. | |
| reducer | handler | |
| module | operation group | `operation group` |
| scope (`global`, `local`) | namespace, layer | |
| drive | folder tree, workspace | `folder tree` |
| editor | document editor (after the first mention), viewer | |
| drive app | app (in prose), drive editor | `drive editor` |
| processor, relational processor, analytics processor | listener, indexer | |
| subgraph | GraphQL API, endpoint | |
| Connect, Switchboard, Vetra, Vetra Studio | the UI, the server, the dev server | `the dev server` |
| reactor | engine, backend | |
| `reactor-mcp` | the MCP, MCP server (after the first mention) | `the MCP` |
| coding agent | AI, assistant, LLM | |

## Accuracy

- Check every command, flag, path, export, file name, and default against the source at this commit. Write nothing you didn't check.
- When the current form and the source disagree with an older doc or skill, the source wins.
- Show what the reader sees: the files a command writes, the output that means success.

## Style

Apply the deslop and technical-writing skills in strict mode. The rules that matter most here:

- Talk to the reader as "you", in the present tense. Write steps as commands. Put the condition before the step: "To add a local scope, ..."
- One thought per sentence. Split instructions longer than about 20 words.
- No em dashes, no adverbs, no filler ("in order to", "it's worth noting"), no promotional words ("powerful", "seamless", "simply", "easy").
- No closing summary or recap. End on the last fact or step.
- Numbered lists for sequences. Bullets for sets. Tables for items compared on the same attributes.
- Code in code font. UI labels in bold.
- American spelling: "recognize", "behavior", "color".
- Use serial commas: "drives, documents, and editors". Vale catches only some missing ones, so check each list you write or change.
- Put punctuation outside quotation marks, unless it belongs to the quoted text.

Vale checks every page with its spelling check, the Google developer style, and the Powerhouse rules in `apps/academy/vale/`. Where Google's word list disagrees with the terms table, the table wins. To check the pages, run `pnpm verify:prose` in `apps/academy`. To accept a new product or technical term, add it to `vale/styles/config/vocabularies/Powerhouse/accept.txt`.
