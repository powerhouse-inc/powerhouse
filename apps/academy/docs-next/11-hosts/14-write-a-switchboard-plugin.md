---
title: Write a Switchboard plugin
description: Write a plugin module that hooks into Switchboard's start and shutdown, with `onHttpMounting`, `onReactorReady`, `onSubgraphsRegistering`, `onDrivesReady` and `onShutdown`, add drives with `contributions`, and list it in `hosts/switchboard/host.js`. Read it to run your own code inside the project's Switchboard.
---

# Write a Switchboard plugin

A Switchboard plugin is a module that Switchboard calls at fixed moments while it starts and stops. The built-in features, MCP, attachments, workflows and privacy, are plugins of the same kind. The plugin framework comes from `@powerhousedao/host-core`, which its package marks as experimental.

For GraphQL or HTTP routes, write a subgraph instead. See [Create a subgraph](../06-subgraphs/01-create-a-subgraph.md) and [Add HTTP routes and webhooks](../06-subgraphs/06-add-http-routes-and-webhooks.md). For tables built from operations, write a processor. See [How processors work](../07-processors/01-how-processors-work.md).

## Write the plugin

A plugin module default-exports a plugin object:

```js
// hosts/switchboard/plugins/model-count.js
// @ts-check

/**
 * The context fields this plugin reads.
 * @typedef {object} ModelCountContext
 * @property {import("@powerhousedao/reactor").IReactorReadClient} read
 * @property {import("document-model").ILogger} logger
 */

/** @type {import("@powerhousedao/host-core").HostPlugin<{ onReactorReady: (ctx: ModelCountContext) => Promise<void> }>} */
export default {
  name: "model-count",
  appliesTo: "switchboard",
  hooks: {
    onReactorReady: async (ctx) => {
      const models = await ctx.read.getDocumentModelModules();
      ctx.logger.info(`Serving ${models.results.length} document model(s)`);
    },
  },
};
```

| Field | Meaning |
| --- | --- |
| `name` | The plugin's id in logs and errors. Required. |
| `appliesTo` | The hosts that accept the plugin: `switchboard`, or `reactor` for any reactor host. Default `reactor`. |
| `hooks` | Functions Switchboard calls at the moments below. |
| `contributions` | Data Switchboard merges, such as `drives`. |
| `configSchema` | A Zod schema for the entry's `config`. Without one, an object plugin refuses a `config`. |
| `enforce` | `"pre"` or `"post"`, to run before or after the other plugins. |
| `dependsOn` | Names of plugins this one needs. A missing one fails the start. |

To take settings, default-export a factory instead. Switchboard calls it with the entry's `config`:

```js
export default (config) => ({ name: "model-count", appliesTo: "switchboard", hooks: { /* ... */ } });
```

Switchboard doesn't export the type of the context it passes, so describe the fields a plugin reads, as the preceding `@typedef` does. Files under `hosts/` are type-checked by `tsc -p hosts`.

## List it in the host

Add the module to `runner.plugins` in `hosts/switchboard/host.js`, as a path from the project root that starts with `./`:

```js
plugins: [
  "@powerhousedao/switchboard/plugins/mcp",
  "@powerhousedao/switchboard/plugins/attachments",
  "@powerhousedao/switchboard/plugins/workflows",
  "./hosts/switchboard/plugins/model-count.js",
],
```

A path without `./` resolves as a package name and fails. A plugin from an installed package goes in by its specifier, such as `@acme/tools/switchboard-plugin`.

At start, Switchboard lists the plugins it runs and which plugins run each hook:

```text
[switchboard:plugins]   • model-count [dependency] (./hosts/switchboard/plugins/model-count.js)
[switchboard:plugins] hook onReactorReady → model-count
```

The plugin runs wherever the host file runs: `ph run switchboard`, `ph vetra` and the compound hosts built on the switchboard host. The Docker image and the classic `ph switchboard` don't read host files, and `ph build` doesn't package `hosts/`.

## The hook moments

Switchboard calls the hooks in this order:

| Hook | Called | The context holds by then |
| --- | --- | --- |
| `transformServerOptions(options, ctx)` | Before any store or port opens. Returns the options it receives, or changed ones. | `logger`, `config`, `options` |
| `onHttpMounting(ctx)` | Once the HTTP API exists. | `api`, `serverPort` |
| `onReactorReady(ctx)` | Once the reactor runs. | `read`, `write`, `graphqlManager` |
| `onSubgraphsRegistering(ctx)` | Before the GraphQL router updates with late subgraphs. | Everything in the preceding rows |
| `onDrivesReady(ctx)` | After Switchboard creates its default drive and attaches remote drives. | Everything in the preceding rows |
| `onShutdown(ctx)` | In the shutdown, after the reactor stops taking jobs and before the API and the stores close. | Everything in the preceding rows |

- `ctx.read` is the reactor's read client and `ctx.write` its write client. See [Reactor client reference](../03-documents-and-drives/02-reactor-client-reference.md).
- `ctx.config` is the parsed Switchboard config. `ctx.logger` is Switchboard's logger.
- `transformServerOptions` runs plugin by plugin, each on the previous one's result. `onSubgraphsRegistering` and `onShutdown` run one plugin at a time, in order. The other hooks run for all plugins at once.
- An error a start hook throws fails the start. An error in `onShutdown` skips the later plugins' `onShutdown` and the API's close, which stops the HTTP server and the read-model database. Switchboard logs it and goes on to close the reactor database. Catch errors inside the hook.
- The reactor runs no more jobs by `onShutdown`, so don't write documents there.

Under `ph run`, Switchboard creates the drives of `reactor.drives` after `onDrivesReady`, so on a fresh host the hook can find no drives yet. A hook that needs them waits for them itself.

Switchboard declares an `onReadModelsRegistering` hook but doesn't call it, so a plugin can't register a read model.

## Add drives

`contributions.drives` declares drives in the shape of `reactor.drives`:

```js
contributions: {
  drives: [{ slug: "audit", name: "Audit" }],
},
```

Switchboard creates them after the host's own drives. A drive the host declares with the same slug wins. `ph run switchboard --explain drives` names the plugin as the source of each drive it adds.
