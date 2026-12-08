---
title: How hosts work
description: "What a host is: a `hosts/<name>/host.js` file that names a runner, its plugins and its config, and how `ph run <host> [verb]` starts it. Read it before you change a host file, add one, or run one."
---

# How hosts work

A host is one application the project runs, such as Switchboard, Connect, or both together. Each host is a folder under `hosts/` that holds a `host.js` file. `ph run <host> [verb]` reads that file, loads the runner module it names, and calls the runner's verb.

The host framework comes from `@powerhousedao/host-core`, which its package marks as experimental. File shapes and runner options can change between releases.

## The hosts `ph init` writes

| Host | Runner module | What it runs |
| --- | --- | --- |
| `connect` | `@powerhousedao/ph-cli/runners/connect` | Connect with its own reactor in the browser. See [Hosts and Connect plugins](../08-connect/12-hosts-and-plugins.md). |
| `switchboard` | `@powerhousedao/ph-cli/runners/switchboard` | Switchboard with the project's document models, subgraphs, and processors. See [Configure Switchboard](03-configure-switchboard.md). |
| `vetra` | `@powerhousedao/host-core/runners/compound` | The `switchboard` and `connect` hosts together, with the Vetra Studio plugins. `ph vetra` runs it. See [Run the project](../01-get-started/04-run-the-project.md). |
| `desktop` | `@powerhousedao/desktop/runner` | A production Switchboard and a built Connect. They run in a native window or headless. See [Build a desktop app](07-build-a-desktop-app.md). |
| `assistant` | `@powerhousedao/clint/mastra-runner` | An agent API attached to a running Switchboard. See [The `assistant` and `cli` hosts](08-assistant-and-cli-hosts.md). |
| `cli` | `@powerhousedao/host-core/runners/compound` | Switchboard and Connect together, with Connect as a client of Switchboard. See [The `assistant` and `cli` hosts](08-assistant-and-cli-hosts.md). |

`ph init` also writes `hosts/README.md`, which describes the format, and `hosts/tsconfig.json`, `hosts/types.d.ts` and `powerhouse.config.d.json.ts`, which let `tsc -p hosts` type-check the host files.

## The host file

A host file default-exports plain data:

```js
// hosts/switchboard/host.js
// @ts-check
import config from "../../powerhouse.config.json" with { type: "json" };

/** @satisfies {PHHost} */
export default {
  name: "my-project-switchboard",
  runner: {
    module: "@powerhousedao/ph-cli/runners/switchboard",
    port: config.reactor?.port ?? 4001,
    plugins: [
      "@powerhousedao/switchboard/plugins/mcp",
      "@powerhousedao/switchboard/plugins/attachments",
      "@powerhousedao/switchboard/plugins/workflows",
    ],
  },
  reactor: {
    protocol: config.connect?.reactor ?? {},
    drives: [{ slug: "powerhouse", name: "my-project" }],
  },
};
```

| Key | Holds |
| --- | --- |
| `name` | The display name. Renaming a host doesn't move its stored data. |
| `runner` | `module`, the runner to load, and the runner's options, such as `port`, `defaultVerb` and `plugins`. |
| `config` | Settings the runner hands to the application, such as `config.switchboard` or Connect's `connect` block. |
| `profile` | `appId`, `name`, `description` and `icon` of the application. |
| `reactor` | The reactor: `backends`, `protocol` and `drives`. A host has `reactor` or `children`, never both. |
| `children` | The members of a compound host. See [Compound hosts](09-compound-hosts.md). |

`ph run` refuses a host file that breaks these rules:

- A host file imports only `powerhouse.config.json`, sibling `../<host>/host.js` files and generated `../<host>/outputs.js` files.
- A host file never reads `process.`. It reads an environment variable with a `{ $env: "NAME" }` token, where the runner's schema accepts one.
- The export survives a JSON round trip: no functions, no `undefined` values, no class instances.

## Plugins: a listed plugin is on

`runner.plugins` lists the host's plugins. A listed plugin is on, and a plugin left out is off. An entry is a module specifier, or an object:

```js
{ module: "@powerhousedao/switchboard/plugins/workflows", verbs: ["dev"], config: { drive: false } }
```

- `enabled: false` turns the entry off without removing it.
- `verbs` limits the entry to those verbs. The default is every verb.
- `config` goes to the plugin, which validates it. A plugin object that declares no config schema refuses one. A plugin factory receives the `config` as it is.
- A specifier listed twice fails the start.

Plugins resolve from the project's dependencies, the same way runner modules do.

## Verbs

`ph run <host> [verb]` calls the verb on the host's runner. Without a verb, it calls `run`, or the runner's `defaultVerb`. The verbs each runner takes:

| Runner | Verbs |
| --- | --- |
| Switchboard | `run`, `serve`, `dev`, `build`, `migrate`, `migrate-status`, `reset` |
| Connect | `run`, `dev`, `build`, `serve` |
| Compound | `run`, `dev`, `build`, `serve` |
| Desktop | `run`, `serve`, `dev`, `build` |
| Assistant | `run`, `serve`, `build` |

Arguments after the verb go to the runner and win over the host file:

```bash
ph run switchboard dev --port 4002
```

`ph <host> [verb]` is short for `ph run <host> [verb]` when `<host>` isn't a `ph` command. `ph desktop dev` runs `ph run desktop dev`. `ph switchboard` and `ph connect` are commands of their own, the classic ones, and don't read the host files. `ph vetra` is the exception: in a project with `hosts/vetra/host.js`, it runs `ph run vetra`.

## Read values from other hosts and the environment

A host file reads values it doesn't know until another host starts through tokens, resolved when the host starts:

| Token | Resolves to |
| --- | --- |
| `{ $output: { host: "switchboard", path: ["drives", "powerhouse", "url"] } }` | An output of a running host, or of a member of the same compound. |
| `{ $env: "NAME" }` | An environment variable. An unset variable fails the start and names it. |
| `"${userData}"`, `"${projectRoot}"` | Inside a string: the project root, or `PH_USER_DATA_DIR` for `userData` when it's set. |
| `{ $map: { over, to } }` | A list rendered from a collection output, with `{ $key: true }` and `{ $item: [...] }` for each element. |

`ph generate hosts` writes `hosts/<host>/outputs.js` for each host that produces outputs, so you can write `switchboard.drives.powerhouse.url` instead of the `$output` token. Run it again after you change a producer's runner or drives: a stale `outputs.js` fails the load.

Tokens read the environment of the shell that runs `ph run`. A variable that is only in the project's `.env` is unset for a token. Switchboard reads `.env` for its own settings, under the values the shell sets. `ph run` doesn't read `.env.local`. `PH_NO_DOTENV=1` turns `.env` off.

## Inspect a host before or while it runs

- `ph run <host> --explain drives` prints the drives the host serves and where each declaration comes from.
- `ph run <host> --explain outputs` prints what each host produces, the tokens it reads, and the start order they imply.
- `ph run <host> --debug` prints the resolved host, runner, and verb before the runner starts.
- `ph run <host> --stop` stops the project's running instance of the host and returns once it has stopped.

To check a host without starting it, see [Check a host](02-check-a-host.md).
