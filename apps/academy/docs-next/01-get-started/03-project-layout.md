---
title: Project layout
description: Every folder and file `ph init` writes, who owns each one, and where document models, editors, drive apps, processors, subgraphs and Connect routes live. Read it to find a file, or to check whether you may edit it.
---

# Project layout

A project made by `ph init` has the folders and files below. Edit the files you own. Never edit a generated file, because codegen rewrites it.

## Where each module lives

| Module | Folder | Create it with |
| --- | --- | --- |
| Document model | `document-models/<name>/` | `ph generate document-model --name <name>`. See [Create a document model](../02-document-models/02-create-a-document-model.md). |
| Editor | `editors/<name>/` | `ph generate editor --name <name> --document-type <type>`, or with its document model. See [Create an editor](../04-editors/01-create-an-editor.md). |
| Drive app | `editors/<name>/` | `ph generate app --name <name>`. See [Create a drive app](../05-drive-apps/01-create-a-drive-app.md). |
| Processor | `processors/<name>/` | `ph generate processor --name <name>`. See [Create a processor](../07-processors/02-create-a-processor.md). |
| Subgraph | `subgraphs/<name>/` | `ph generate subgraph --name <name>`. See [Create a subgraph](../06-subgraphs/01-create-a-subgraph.md). |
| Connect route | `hosts/connect/routes/` | See [Add a page to Connect](../08-connect/02-add-a-page.md). |

`ph generate` writes a module's files once. After that they are yours. It also adds the module to the generated lists in its folder and to `powerhouse.manifest.json`.

The folder names come from `documentModelsDir`, `editorsDir`, `processorsDir` and `subgraphsDir` in `powerhouse.config.json`. See [powerhouse.config.json reference](09-powerhouse-config.md).

## Folders

| Folder | Holds | Owner |
| --- | --- | --- |
| `document-models/` | One folder per document model. | You |
| `editors/` | One folder per editor or drive app. | You |
| `processors/` | One folder per processor. | You |
| `subgraphs/` | One folder per subgraph. | You |
| `pieces/` | Workflow pieces, one folder each, and `pieces/index.ts`, the list of pieces the project ships. `ph generate piece` creates the folder. See [Create a piece](../10-workflows/05-create-a-piece.md). | You |
| `hosts/` | The applications the project runs, one `hosts/<host>/host.js` each: `vetra`, `connect`, `switchboard`, `cli`, `desktop` and `assistant`, plus `agent` once `ph generate agent` has run. `ph run <host>` runs one. `hosts/README.md` describes the format. See [How hosts work](../11-hosts/01-how-hosts-work.md). `hosts/connect/style.css` holds the theme of this project's Connect, which packages don't ship. | You |
| `agents/` | Prompt sources for the agent of the `assistant` host, and the agents of the project's Cli: `ph generate agent` writes `agents/<name>.agent.ts` (the factory), `agents/agent.ts` (the assembly the Cli loads) and a profile per agent. See [The agent host](../11-hosts/08-assistant-and-cli-hosts.md#the-agent-host). | You |
| `cli/` | `cli/index.ts`, the package's `./cli` export (`defineCli`), which `ph build` builds and `ph run agent` runs. `ph generate agent` writes it once. | You |
| `docker/` | Entry scripts and the nginx config that `Dockerfile` uses. | You |
| `.github/workflows/` | `sync-and-publish.yml`, a workflow that updates Powerhouse, builds and tests the package, and publishes it to npm and as Docker images. | You |
| `.claude/`, `.cursor/`, `.gemini/` | Settings of Claude Code, Cursor and Gemini CLI. `.cursor/mcp.json` and `.gemini/settings.json` declare the `reactor-mcp` server. `.claude/settings.local.json` enables the `reactor-mcp` server that `.mcp.json` declares. | You. `ph migrate` adds the keys it owns. |
| `.agents/` | `powerhouse-managed.json`, the list of agent files and skills `ph migrate` manages. When you delete a listed file or skill, `ph migrate` doesn't write it again. | `ph migrate` |
| `.agents/skills/`, `.claude/skills/` | Skills for coding agents, the same copy in both folders. `ph init` and `ph migrate` copy them from `@powerhousedao/codegen` and from installed packages that ship skills, such as `@powerhousedao/connect`. `ph install` and `ph uninstall` update the packages' skills. A skill folder you write yourself stays. | `ph migrate` overwrites the copied ones |
| `.ph/` | Local state: reactor storage, keys, the Vetra runtime record `vetra-runtime.json`, the log `vetra.log`, and generated Connect routes. Git ignores it. | Generated. Never edit. |
| `backup-documents/` | Copies of Vetra Studio source documents. Git ignores it. | Generated |
| `dist/`, `coverage/` | Output of `ph build` and of `npm run test:coverage`. Git ignores them. | Generated |

## Root files

| File | Holds | Owner |
| --- | --- | --- |
| `AGENTS.md` | Guidance for coding agents. Its Powerhouse block, between the `powerhouse:begin` and `powerhouse:end` markers, points them at the docs installed with `@powerhousedao/ph-cli`. `ph vetra` and `ph migrate` rewrite the block. | You, below the end marker |
| `CLAUDE.md` | `@AGENTS.md` on its first line, so Claude Code reads `AGENTS.md`. | You, below the first line |
| `.mcp.json` | The `reactor-mcp` server for Claude Code: `node --run mcp`. | You |
| `package.json` | Name, version, scripts and dependencies. `files` lists only `dist/`, so a published package holds the build. | You. `ph migrate` updates the Powerhouse dependencies and the scaffold's scripts. |
| `powerhouse.config.json` | Project config: module folders, ports (`reactor.port`, `studio.port`, `vetra.connectPort`), installed `packages`, and Connect's settings under `connect`. | You. See [powerhouse.config.json reference](09-powerhouse-config.md), and for `connect`, [Connect runtime config](../08-connect/09-runtime-config.md). |
| `powerhouse.manifest.json` | The package's manifest: `name`, `description`, `category`, `publisher`, and lists of its modules. | You for the metadata. Codegen keeps the module lists. |
| `style.css` | The package's styles for its editors and routes. `ph build` ships them. | You. `ph migrate` keeps the imports at the top current. |
| `index.html` | The page of the project's Connect. | You |
| `tsconfig.json`, `vitest.config.ts`, `.oxlintrc.json`, `.oxfmtrc.json` | TypeScript, test, lint and format settings. | You. `ph migrate` adds what the template has and keeps your values. |
| `.gitignore`, `.npmrc`, `pnpm-workspace.yaml` | Git and package manager settings. `ph init` writes `pnpm-workspace.yaml` only for pnpm. | You |
| `Dockerfile` | Container images of the project's Connect and Switchboard. | You |
| `README.md`, `LICENSE` | The scaffold's readme and the AGPL-3.0 license. | You |

## Generated files

Codegen writes and rewrites these files. Each starts with a comment that says not to edit it.

| File | Holds |
| --- | --- |
| `index.ts` | The package's entry: document models, upgrade manifests, editors, the processor factory and the manifest. |
| `reactor/index.ts` | The package's entry without editors. |
| `main.tsx` | Starts Connect with this package and reloads it when the code changes. |
| `document-models/document-models.ts`, `document-models/index.ts`, `document-models/upgrade-manifests.ts` | The lists of document models and their upgrade manifests. |
| `editors/editors.ts`, `editors/index.ts` | The list of editors and drive apps. |
| `processors/factory.ts`, `processors/index.ts`, `processors/connect.ts`, `processors/switchboard.ts` | The processor factory and the processors that run in Connect and in Switchboard. |
| `subgraphs/index.ts` | The list of subgraphs. |
| `hosts/types.d.ts`, `powerhouse.config.d.json.ts` | Types that `tsc -p hosts` checks the host files against. `ph generate hosts` rewrites them. |

To take over `index.ts`, `main.tsx` or `reactor/index.ts`, delete the line `This file is auto-generated and updated by codegen`. Codegen then leaves the file alone.
