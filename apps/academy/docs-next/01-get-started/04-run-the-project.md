---
title: Run the project
description: Start Vetra with `ph vetra` and its options, let a coding agent start it through `reactor-mcp`, find the Connect URL in `.ph/vetra-runtime.json`, reload, restart or stop Vetra, and use or turn off the DevTools dock. Read it before you open the project in a browser or call a `reactor-mcp` tool.
---

# Run the project

`ph vetra` starts Vetra, the project's development environment: a Switchboard that runs the reactor and serves GraphQL and `reactor-mcp`, and Vetra Studio, a Connect that shows the project's drives and documents. Both load the project's code and reload it when it changes.

## Start Vetra in a terminal

Run:

```bash
ph vetra
```

In a project made by `ph init`, `ph vetra` runs the `vetra` host in `hosts/vetra/host.js`. `ph run vetra` and `npm run vetra` do the same.

Vetra takes its ports from `powerhouse.config.json`: `reactor.port` for Switchboard and `vetra.connectPort` for Vetra Studio. `ph init` derives both from the project name, so two projects can run at the same time.

Once Vetra is ready, it writes `.ph/vetra-runtime.json`:

```json
{
  "pid": 48213,
  "projectName": "my-project",
  "switchboardPort": 7491,
  "connectPort": 2491,
  "switchboardUrl": "http://localhost:7491/graphql",
  "mcpUrl": "http://localhost:7491/mcp",
  "connectUrl": "http://localhost:2491/",
  "startedAt": "2026-11-27T09:30:00.000Z"
}
```

The ports differ per project. Open `connectUrl` in a browser to use Vetra Studio. Vetra deletes the file when it stops.

When the project has legacy document models or legacy subgraphs, Vetra logs one warning that names them. See [Legacy code](../13-legacy-and-migration/01-legacy-code.md).

## Pass options to `ph vetra`

`ph vetra` hands its options to the `vetra` host, which passes each one to the Switchboard or the Vetra Studio that takes it. The options for this run win over `powerhouse.config.json` and the host files:

| Option | Effect |
| --- | --- |
| `--switchboard-port <port>` | Switchboard's port, in place of `reactor.port`. |
| `--connect-port <port>` | Vetra Studio's port, in place of `vetra.connectPort`. |
| `--db-path <path-or-url>` | Where Switchboard stores documents and read models. A `postgres://` URL uses Postgres. See [Choose Switchboard's storage](../11-hosts/04-choose-switchboard-storage.md). |
| `--interactive` | Vetra's code generation, which runs in Vetra's Switchboard, asks `Do you want to proceed with code generation? (y/n)` in the terminal before it writes code. |
| `--remote-drive <url>` | Vetra's code generation reads the source documents of this remote Vetra drive instead of the local one. |

An option that neither takes stops `ph vetra` before anything starts, with `hosts/vetra: no member accepts <option>` and the list of options each one takes. `--restart`, `--logs`, `--default-drives-url` and `--drives-public-base` belong to the classic `ph vetra` of a project without `hosts/vetra/host.js`. To restart Vetra, stop it and start it again. See [Reload or restart after a change](#reload-or-restart-after-a-change). `--disable-connect` prints `--disable-connect is retired and has no effect` and is ignored. To run Switchboard without Vetra Studio, run `ph run switchboard dev`. See [How hosts work](../11-hosts/01-how-hosts-work.md).

## Let a coding agent start Vetra

`ph init` registers `reactor-mcp` for three coding agents. Each config starts `ph mcp`, which serves the tools over stdio.

| Coding agent | Config | Runs |
| --- | --- | --- |
| Claude Code | `.mcp.json`, enabled in `.claude/settings.local.json`. Tools are named `mcp__reactor-mcp__<tool>`. | `node --run mcp`, the project's `mcp` script |
| Cursor | `.cursor/mcp.json` | The project's `ph-cli`, with `mcp --project-dir ${workspaceFolder}` |
| Gemini CLI | `.gemini/settings.json` | `node --run mcp` |

`ph mcp` works like this:

1. It lists the `reactor-mcp` tools at once, without waiting for Vetra.
2. The first tool call connects to the Vetra that `.ph/vetra-runtime.json` names.
3. If no Vetra runs, that call starts one in the background with `ph run vetra --strictPort` and waits until it is ready. The call can take a while, and reports its progress.
4. The background Vetra writes its output to `.ph/vetra.log`. If it fails to start, the tool call returns an error with the last lines of that log.

`ph mcp` waits 120 seconds for Vetra to start. To change that, add `--start-timeout <seconds>` to the `mcp` script in `package.json`, such as `ph-cli mcp --start-timeout 300`. For Cursor, add it to the `args` of `.cursor/mcp.json`.

For a coding agent:

- Don't start Vetra yourself. Call a `reactor-mcp` tool and let it start Vetra.
- Once a call succeeds, give the user the `connectUrl` from `.ph/vetra-runtime.json`.
- If a call returns a start error, report it to the user with the output it carries.

## Never start a second reactor

Run one Vetra per project. Two reactors in one project share the storage in `.ph/`, and their drives diverge. In a project made by `ph init`, `ph vetra`, `ph run vetra` and `ph mcp` check `.ph/vetra-runtime.json` and refuse to start a second Vetra. `ph vetra` and `ph run vetra` also check `.ph/run/vetra.json`. The messages:

| Message | Cause and fix |
| --- | --- |
| `Vetra is already running for this project (pid <pid>). Stop it before starting another.`, or the same message starting with `vetra` | Use the running Vetra, or stop it first. |
| `.ph/vetra-runtime.json describes a live Vetra for "<name>"`, or `.ph/run/vetra.json describes a live "<name>"` | The record names another project. If the record is wrong, delete the file the message names. |
| `Port <port> is in use, but .ph/vetra-runtime.json names no live Vetra for this project.` | Stop the process that holds the port, or change `reactor.port` in `powerhouse.config.json`. |

In a project without `hosts/vetra/host.js`, a second `ph vetra` prints the URLs of the running Vetra and exits.

`ph vetra` processes of other projects on the machine belong to those projects. Leave them alone.

## Reload or restart after a change

| Change | What happens |
| --- | --- |
| Code in `document-models/`, `subgraphs/` or `processors/` | Switchboard reloads it. If the code fails to load, `getCodegenStatus` lists it under `loadFailures`. |
| Editors and drive apps | Vetra Studio reloads them in the browser. |
| New Connect routes, or `connect` settings in `powerhouse.config.json` | Vetra Studio picks them up and restarts itself when needed. |
| A package installed with `ph install`, or the `reactor` or `packages` settings in `powerhouse.config.json` | Restart Vetra. Vetra reads these at startup. |

To restart Vetra:

- A coding agent calls the `restartVetra` tool. It stops Vetra, starts it again in the background, and returns the new URLs.
- In a terminal, stop Vetra and run `ph vetra` again.

## Stop Vetra

- In the terminal that runs it, press Ctrl-C.
- From another terminal in the project, run `ph run vetra --stop`. It returns once Vetra has stopped.
- A Vetra that `reactor-mcp` started runs in the background. Stop it with `ph run vetra --stop`, or stop the process whose `pid` `.ph/vetra-runtime.json` names.

## Use the DevTools dock

Vetra Studio loads DevTools, a dock over the page that shows the project's document models, editors, drive apps, subgraphs and processors as its code has them. `ph run connect dev` loads it too. Press Alt+Shift+D, or ⌥⇧D on macOS, to show or hide it, and Alt+Shift+K, or ⌥⇧K, for its command palette.

DevTools runs only on a dev server. It answers a browser on the same machine only, so a page opened through a forwarded port, a proxy or a container shows the dock without project data.

To turn DevTools off for one run, set `PH_DEVTOOLS=0`. It is also off with `NODE_ENV=production`. To turn it off for good, add this entry to `runner` in `hosts/connect/host.js`. Vetra Studio takes the `connect` host's runner settings, so the entry turns it off there too:

```js
// hosts/connect/host.js, in runner
devPlugins: [{ module: "@powerhousedao/devtools/connect", enabled: false }],
```

`runner.devPlugins` also loads dev-server plugins of your own. A dev-server plugin is a module that default-exports a host plugin with a `devServer` hook, which returns Vite plugins. Only a dev server loads it, so nothing it adds reaches a build:

```ts
import type { ConnectDevPlugin } from "@powerhousedao/host-core";
import type { Plugin } from "vite";

const inspector: ConnectDevPlugin<Plugin> = {
  name: "inspector",
  appliesTo: "connect",
  hooks: {
    devServer: ({ projectRoot }) => [inspectorVitePlugin(projectRoot)],
  },
};

export default inspector;
```

`inspectorVitePlugin` stands for your own Vite plugin. Put the module in a package the project depends on, and list it in `runner.devPlugins` as `{ module: "<package>" }`. `ph` resolves the module from the project's dependencies, as it resolves runner modules. When a plugin you list fails to load, Connect's dev server doesn't start.

## Keep `AGENTS.md` current

The Powerhouse block of `AGENTS.md`, between the `powerhouse:begin` and `powerhouse:end` markers, points coding agents at the docs installed with `@powerhousedao/ph-cli`. `ph vetra` and `ph run vetra` rewrite the block when the installed Powerhouse version changes its text, and print `Updated the Powerhouse block in AGENTS.md to match the installed ph-cli.` Text outside the markers stays as it is. Commit the change with your work.

To turn the rewrite off, add this key to `powerhouse.config.json`:

```json
{
  "agentsMd": { "autoUpdate": false }
}
```

The key stops only the dev commands. `ph migrate` still rewrites the block, because it updates every file it manages.
