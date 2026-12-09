---
title: Turn on workflows
description: Check that the project's Switchboard and Connect run workflows, open Workflow Studio, turn workflows off, and set what a deployment needs, such as the secrets key and the public URL. Read it before you build the first workflow of a project, or before you deploy one.
---

# Turn on workflows

A project made by `ph init` runs workflows. The switchboard host lists the workflows plugin, and `ph vetra` adds Workflow Studio to its Connect.

## Check the hosts

The plugin entries are in the host files:

- `hosts/switchboard/host.js` lists `"@powerhousedao/switchboard/plugins/workflows"` in `runner.plugins`. Switchboard then loads `@powerhousedao/workflow`, starts the workflow runtime, and serves the Workflows drive.
- `hosts/vetra/host.js`, `hosts/cli/host.js` and `hosts/desktop/host.js` add `@powerhousedao/connect/plugins/workflows` to the plugins of their Connect. Its `config.drive` reads the Workflows drive's URL from the switchboard member's output, at the path `["drives", "workflows", "url"]`. Connect then loads Workflow Studio and the workflow and connection editors.

A plugin that the host lists is on. See [Hosts and Connect plugins](../08-connect/12-hosts-and-plugins.md) for the Connect plugins, and [Configure Switchboard](../11-hosts/03-configure-switchboard.md) for the Switchboard plugins.

## Open Workflow Studio

1. Run `ph vetra`.
2. Check the Switchboard log for these lines:

   ```text
   Registered /graphql/workflow-runtime subgraph.
   Workflow runtime started
   ```

3. In Connect, open the **Workflows** drive. It opens in Workflow Studio, which lists the workflows, the connections, and the runs.

When Switchboard stops at start with `Workflows are enabled but @powerhousedao/workflow could not be loaded`, it couldn't import the package. Install the project's dependencies again.

## Change the `Workflows` drive

The switchboard plugin entry takes a `drive` setting. Without one, the plugin serves a drive with the slug `workflows` and the name `Workflows`:

```js
// hosts/switchboard/host.js, in runner.plugins
{
  module: "@powerhousedao/switchboard/plugins/workflows",
  config: { drive: { slug: "automations", name: "Automations" } },
},
```

The keys of `drive` include `slug`, `name`, `id` and `icon`. `drive: false` runs workflows without a drive.

The Switchboard reports the drive under the slug you declare. The Connect workflows entries in `hosts/vetra/host.js`, `hosts/cli/host.js` and `hosts/desktop/host.js` read it at `["drives", "workflows", "url"]`:

- After you change `slug`, replace `"workflows"` in that path with the new slug, in each of the three files.
- With `drive: false`, delete the Connect workflows entry from each of the three files.

## Turn workflows off

- To turn them off in a host, delete the workflows plugin entry from `hosts/switchboard/host.js`. The Connect plugin reads the drive of the Switchboard plugin, so delete the Connect workflows entry in `hosts/vetra/host.js`, `hosts/cli/host.js` and `hosts/desktop/host.js` too.
- To stop the runtime for one start, set `PH_WORKFLOWS_ENABLED=false`. A `false` in the environment wins over the host file. The Workflows drive and Workflow Studio stay, with no runtime behind them: no trigger fires, and the `workflowRuntime` API is absent.

`workflows.enabled` in `powerhouse.config.json` applies only to a switchboard host without `runner.plugins`. In the same way, a Connect host that lists `runner.plugins` loads Workflow Studio only when it lists `@powerhousedao/connect/plugins/workflows`, and `app.workflowsEnabled`, which falls back to `workflows.enabled`, applies only to a Connect host without `runner.plugins`. See [Hosts and Connect plugins](../08-connect/12-hosts-and-plugins.md) and [Connect runtime config](../08-connect/09-runtime-config.md).

## Settings for a deployment

Switchboard reads these environment variables. `ph vetra` works without them.

| Variable | Set it when |
| --- | --- |
| `PH_WORKFLOWS_SECRETS_MASTER_KEY` | Always in production. It is 64 hex characters, the key that encrypts connection secrets. Switchboard requires it when its read model is on Postgres. On PGlite, without it, the runtime generates `.ph/secrets.key`. A different key can't read the secrets stored with the first one. |
| `PUBLIC_URL` | A workflow has a webhook trigger, or a provider calls back. It is the origin in the URLs the runtime gives out. Without it, the URLs start with `http://localhost:<port>`. `RENDER_EXTERNAL_URL` and `HEROKU_APP_DEFAULT_DOMAIN_NAME` are read when it is unset. |
| `PH_WORKFLOWS_EGRESS_ALLOW_ADDRESSES` | A piece must reach a private or loopback address. It takes addresses or CIDR ranges, separated by commas. |
| `PH_WORKFLOWS_RUN_RETENTION_DAYS` | Runs must stay longer or shorter than 30 days. `0` keeps every run. |
| `PH_WORKFLOWS_SINGLETON_OWNER` | The host name changes on each deploy, such as a new container id. It names the process that runs workflows, so a restart takes its lease back. |

The package `@powerhousedao/workflow` ships `dist/powerhouse.manifest.json`, which lists every `PH_WORKFLOWS_` variable under `config`, with its description. See [Switchboard environment variables](../11-hosts/13-switchboard-environment-variables.md) for the variables of Switchboard itself.
