---
title: Compound hosts
description: Run several hosts as one stack with `@powerhousedao/host-core/runners/compound`, change a member's runner, config or reactor in `children`, wire members together with `$output` tokens in `reactor.backends`, and set the start order. Read it to write a host like `vetra`, `cli` or `desktop`, or to change one.
---

# Compound hosts

A compound host starts other hosts, its members, and supervises them as one stack. The scaffolded `vetra` and `cli` hosts are compound hosts, and the `desktop` runner builds on the same runner. The compound runner is `@powerhousedao/host-core/runners/compound`. Its package marks it as experimental.

## Declare the members

`children` maps each member's name to a wrapper around a host folder:

```js
// hosts/stack/host.js
// @ts-check
import switchboard from "../switchboard/host.js";
import connect from "../connect/host.js";

/** @satisfies {PHHost} */
export default {
  name: "stack",
  runner: { module: "@powerhousedao/host-core/runners/compound" },
  children: {
    "stack-switchboard": {
      host: "switchboard",
      reactor: {
        protocol: switchboard.reactor.protocol,
        backends: {
          main: {
            kind: "in-process",
            storage: { kind: "path", dataDir: { $env: "STACK_DATA_DIR" } },
          },
        },
        drives: switchboard.reactor.drives,
      },
    },
    "stack-connect": {
      host: "connect",
      reactor: {
        protocol: connect.reactor.protocol,
        backends: {
          sb: {
            kind: "remote",
            remote: {
              url: { $output: { host: "switchboard", path: ["drives", "powerhouse", "url"] } },
            },
          },
        },
        drives: [
          {
            slug: "powerhouse",
            remote: {
              url: { $output: { host: "switchboard", path: ["drives", "powerhouse", "url"] } },
            },
          },
        ],
      },
    },
  },
};
```

Run it with `ph run stack`. A wrapper takes four keys:

| Key | Effect on the member |
| --- | --- |
| `host` | The folder under `hosts/` the member starts from. Required. |
| `runner` | Merged key by key over the member's own `runner`. Use it to change the port or the plugins. |
| `config` | Replaces the member's `config` whole. |
| `reactor` | Replaces the member's `reactor` whole. Copy what you keep, such as `protocol` and `drives`, as the example does. |

To add a plugin to a member, spread the member's own list. The `vetra` host does this:

```js
runner: {
  plugins: [
    ...switchboard.runner.plugins,
    { module: "@powerhousedao/vetra-studio/switchboard", verbs: ["dev"] },
  ],
},
```

## Wire the members together

A member reads another member's outputs with `$output` tokens. `{ $output: { host: "switchboard", path: [...] } }` reads the member whose `host` is `switchboard`. Each token resolves when the member that reads it starts, against the outputs of the members started before it.

A switchboard member's outputs are its `origin`, its `endpoints.graphql` and `endpoints.mcp`, and `drives.<slug>.id` and `drives.<slug>.url` for every drive it serves.

A backend's kind decides what the member runs:

| `kind` | Meaning |
| --- | --- |
| `in-process` | The reactor runs in the member's own process, or in the browser's main thread for Connect. |
| `worker` | Connect's reactor runs in a shared worker in the browser. |
| `remote` | No local reactor. The member is a client of the Switchboard that `remote.url` names. |

A `remote.url` is a Switchboard drive address, `<switchboard>/d/<slug>`, never a GraphQL endpoint. To reach more drives on the same Switchboard, list them under `reactor.drives` with their own `remote.url`.

An `$env` token, such as the preceding `dataDir`, reads the environment when the member starts. An unset variable fails the start and names it.

## Set the start order

The compound starts a member after every member whose outputs it reads, so the order usually needs no setting. To fix it, set `config.startOrder`:

```js
config: { startOrder: ["stack-switchboard", "stack-connect"] },
```

`startOrder` must name members, each once, and agree with the tokens. Members it leaves out start after the named ones, in declaration order. `ph run stack --explain outputs` prints the order.

The compound stops members in the reverse order. It writes `.ph/run/<host>.json` while it runs; `config.runtimeRecord: false` turns that off.

## Verbs and arguments

- At `run`, each member starts at its own `runner.defaultVerb`, else `run`. The `desktop` host uses this to pair a switchboard at `run` with a Connect at `serve`.
- Any other verb goes to every member: `ph run stack build` builds each member.
- `runner.defaultVerb` on the compound sets its own default. The `vetra` host sets `dev`.

The compound hands each member the arguments after the verb that it accepts. A member gets an argument only when the verb it runs reads it. An argument no member accepts fails the start, and so does one that no member's verb reads, such as `--ignore-type-errors` when no member builds. `ph host check stack` warns when two members use the same port.
