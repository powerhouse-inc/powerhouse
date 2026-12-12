---
title: Configure Switchboard
description: Change what the project's Switchboard runs in `hosts/switchboard/host.js`, with its plugins, `config.switchboard`, `reactor.protocol` and `reactor.drives`, and which value wins when the host file and the environment both set one. Read it to add or remove MCP, attachments, workflows or privacy, or to change a Switchboard setting.
---

# Configure Switchboard

`hosts/switchboard/host.js` configures the Switchboard that `ph run switchboard` starts. The `vetra`, `desktop` and `cli` hosts build on it, so a change here reaches them too. The file has three parts you edit: `runner.plugins`, `config.switchboard` and `reactor`.

## Choose the plugins

`runner.plugins` lists what Switchboard runs beyond the reactor and GraphQL. A listed plugin is on. A plugin left out is off, whatever its environment variable says.

| Plugin | Adds | In the scaffold |
| --- | --- | --- |
| `@powerhousedao/switchboard/plugins/mcp` | `reactor-mcp` at `/mcp`. | Yes |
| `@powerhousedao/switchboard/plugins/attachments` | The attachment service. See [Store attachments](../09-attachments/05-store-attachments.md). | Yes |
| `@powerhousedao/switchboard/plugins/workflows` | The workflow runtime and a Workflows drive. See [Turn on workflows](../10-workflows/02-turn-on-workflows.md). | Yes |
| `@powerhousedao/switchboard/plugins/privacy` | Access and erasure requests. It runs only with `PH_PRIVACY_ENABLED=true` and `PH_PRIVACY_DEPLOYMENT_SECRET` set as well. See [Handle privacy requests](12-handle-privacy-requests.md). | No |
| `@powerhousedao/switchboard/plugins/ai` | An OpenAI-compatible gateway for Switchboard's admins that keeps the provider key on the server. Its `config` needs `defaultModel`. It doesn't mount without authentication unless its `config` sets `allowWithoutAuth: true`, for local development, and it keeps the key in the workflow runtime. | No |

A listed plugin can still be switched off from the environment: `MCP_ENABLED=false` and `PH_WORKFLOWS_ENABLED=false` win over the list. Setting them to `true` has no effect on a host that lists plugins.

The workflows plugin takes one setting, the drive it creates:

```js
{
  module: "@powerhousedao/switchboard/plugins/workflows",
  // Or false: the runtime without a drive.
  config: { drive: { slug: "automations", name: "Automations" } },
},
```

The drive's default slug is `workflows` and its default name is `Workflows`. The `mcp`, `attachments`, and `privacy` plugins take no `config`.

The scaffolded `vetra`, `cli` and `desktop` hosts give Connect the Workflows drive through an entry for `@powerhousedao/connect/plugins/workflows`, which reads the switchboard's output at `["drives", "workflows", "url"]`. After you change the slug, change `"workflows"` in that path in each of those hosts. With `drive: false`, remove those entries.

A project can list a plugin of its own. See [Write a Switchboard plugin](14-write-a-switchboard-plugin.md).

## Set Switchboard's own settings

`config.switchboard` holds the settings of `@powerhousedao/switchboard/config`, such as `server`, `auth`, `inspection`, `workers` and `packages`:

```js
// hosts/switchboard/host.js
export default {
  // name, runner and reactor as before
  config: {
    switchboard: {
      server: { basePath: "/api", https: true },
      inspection: { admin: true },
    },
  },
};
```

The host file sets some keys elsewhere, so `config.switchboard` refuses them:

| Key | Set it in |
| --- | --- |
| `server.port` | `runner.port`, or `--port` after the verb. |
| `server.dev` | The `dev` verb, or `runner.dev: true`. |
| `storage.reactor`, `storage.readModel` | `reactor.backends`. See [Choose Switchboard's storage](04-choose-switchboard-storage.md). |
| `protocol` | `reactor.protocol`. |
| `packages.dynamic` | `reactor.backends.<name>.packages.dynamic`. |
| `drive`, `remoteDrives` | `reactor.drives`. |
| `features.pluginHost` | `runner.plugins`. A host that lists plugins runs exactly those. |
| `logLevel`, `telemetry`, `processorConfig` | Not in a host file. Set the log level with `LOG_LEVEL`. |

A key that both `reactor` and `config.switchboard` set fails validation.

## Keep the protocol in one place

`reactor.protocol` is the reactor's protocol settings: `featureFlags`, `createSignaturePolicy` and `unsupportedStoredDocuments`. The scaffolded `switchboard` and `connect` hosts both read it from `connect.reactor` in `powerhouse.config.json`, so Switchboard and Connect can't disagree. Change it there.

Switchboard refuses to start when an environment variable contradicts the block, such as a `CREATE_SIGNATURE_POLICY` that differs from `createSignaturePolicy`. The error names the variable.

## Declare the drives

`reactor.drives` lists the drives Switchboard serves. At start, Switchboard creates each one it doesn't have, by its slug:

```js
reactor: {
  protocol: config.connect?.reactor ?? {},
  drives: [
    { slug: "powerhouse", name: "my-project" },
    { slug: "archive", name: "Archive", sharingType: "private" },
  ],
},
```

| Field | Meaning |
| --- | --- |
| `slug` | The drive's address, `/d/<slug>`, and the key Switchboard creates it by. Required. |
| `id` | A fixed document id. Without it, the reactor picks one. |
| `projectHash` | `true` derives the id from the project's path and serves the drive under that id. `"id"` derives only the id and keeps `slug` as the address. |
| `name`, `icon` | The drive's name and icon. |
| `preferredEditor` | The drive app Connect opens it in. |
| `documentType` | `powerhouse/document-drive`, the default, or `powerhouse/reactor-drive`. |
| `sharingType`, `availableOffline` | The drive's sharing settings. |
| `remote.url` | A drive this Switchboard syncs with another reactor, as `<reactor>/d/<id or slug>`. See [Sync a drive with another reactor](#sync-a-drive-with-another-reactor). |

Declared drives replace the default drive that Switchboard creates when nothing is declared. Drives a plugin adds, such as the Workflows drive, come after them. A declared drive with the same slug wins over a plugin's. `ph run switchboard --explain drives` prints the result.

## Sync a drive with another reactor

A drive with `remote.url` syncs both ways through one channel. The URL carries no credentials, query or fragment: to sync as a login, use `syncIdentity` (below). Who holds the drive when Switchboard starts decides how the sync begins:

| The drive is held by | Switchboard |
| --- | --- |
| The other reactor only | Pulls it. The URL may name the drive's slug. |
| This Switchboard only | Pushes it. The URL must name the drive's id, not a slug. |
| Both | Pulls and pushes. |
| Neither | Logs an error and tries again, in case one of them gets it. |

Switchboard binds these drives in the background, so a reactor it can't reach doesn't hold up the start. It logs the first failure as an error and tries again, waiting longer each time (up to 30 seconds), until the reactor answers. A URL it can never sync is logged once, with the reason: a slug in a push, or a drive already bound to another reactor.

Switchboard keeps one remote per drive, named `remote-drive-<id>`, across restarts. At start it removes the remotes that versions before 6.4 left, one per start.

An operator binds a drive at runtime with the `syncDriveWithRemote(url)` mutation, and unbinds it with `unsyncDriveFromRemote(driveId)`, for example to bind it to another reactor. Code that starts Switchboard calls `syncRemoteDrive(url)` and `unsyncRemoteDrive(driveId)` on the handle `startSwitchboard` returns. Only `remote.url` drives are tried again in the background. A drive bound at runtime syncs again after a restart if its reactor answers during the start; if it doesn't, bind the drive again.

Without more, Switchboard syncs anonymously. To sync as a `ph login`, point `syncIdentity` at the login's key file and login file:

```js
config: {
  switchboard: {
    syncIdentity: {
      keypairPath: "/home/me/.ph/identities/renown/renown.example.com/.keypair.json",
      storagePath: "/home/me/.ph/identities/renown/renown.example.com/.renown.json",
    },
  },
},
```

Each request then carries a bearer for the login that names the other reactor's host (`aud`). Switchboard's own operations stay signed by its instance key. A missing login logs a warning, and the drives sync anonymously.

## Which value wins

From lowest to highest:

1. `reactor.https` in `powerhouse.config.json`.
2. The `reactor` block of the host file.
3. `config.switchboard`.
4. The environment: the project `.env`, then the shell.
5. The host file's `runner` options `port`, `strictPort` and `dev`. Without `runner.port`, the port is 4001, so `PORT` never applies.
6. The arguments after the verb, such as `--port`.

Three exceptions protect the `reactor` block:

- The `.env` file doesn't override the block's protocol, `DYNAMIC_MODEL_LOADING` or `PH_WORKFLOWS_ENABLED`. A shell variable that contradicts the protocol fails the start.
- When the block sets the reactor store, the reactor store ignores the store URLs in `.env` and a shell `PH_SWITCHBOARD_DATABASE_URL`. Only a `PH_REACTOR_DATABASE_URL` that the shell sets overrides it. Without a `readModel.url` in the block, `DATABASE_URL` and `PH_SWITCHBOARD_DATABASE_URL` still choose the read-model store.
- No environment variable overrides the block's `readModel.url`.

The environment variables are listed in [Switchboard environment variables](13-switchboard-environment-variables.md).
