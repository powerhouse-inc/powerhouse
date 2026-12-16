---
title: Run Switchboard on its own
description: Start the project's Switchboard without Connect with `ph run switchboard`, in production or dev mode, and set its port, public URL, base path, HTTPS, MCP, document model subgraphs, and package loading. Read it to serve the project's GraphQL API from a server, or to test Switchboard without Vetra.
---

# Run Switchboard on its own

`ph run switchboard` starts the Switchboard that `hosts/switchboard/host.js` describes, without Connect. For development with Vetra Studio, use `ph vetra` instead. See [Run the project](../01-get-started/04-run-the-project.md).

## Start Switchboard

To serve the project's built package, build it first, then run:

```bash
ph build
ph run switchboard
```

The verbs:

| Verb | Does |
| --- | --- |
| `run` | Starts Switchboard in production mode. It loads the project's package from its build in `dist/`. |
| `serve` | The same as `run`. |
| `dev` | Starts Switchboard in dev mode. It loads the project's source through Vite and reloads it when it changes. |
| `build` | Builds the project's package, as `ph build` does, and starts nothing. `ph run switchboard build --ignore-type-errors` builds despite type errors without asking. |

At start, Switchboard logs the plugins it runs:

```text
[switchboard:plugins] composition: 3 plugin(s) in order — switchboard-mcp, switchboard-attachments, switchboard-workflows
```

To stop it, press Ctrl-C, or run `ph run switchboard --stop` from another terminal.

## Set the port and address

The scaffolded host file takes its port from `reactor.port` in `powerhouse.config.json`, and 4001 without it. If the port is taken, Switchboard moves to the next free one. To pick the port for one run, or to fail on a taken port:

```bash
ph run switchboard --port 4100 --strictPort
```

Switchboard binds every network interface. To bind one address, set `config.switchboard.server.host` in the host file, such as `"127.0.0.1"`.

## Serve under a public URL or a path

| Setting | Effect |
| --- | --- |
| `BASE_PATH`, or `config.switchboard.server.basePath` | A route prefix for GraphQL, the explorer, package routes, and webhooks. Default `/`. |
| `PUBLIC_URL`, or `config.switchboard.server.publicUrl` | The origin Switchboard puts in webhook URLs. A bare domain gets `https://`. |
| `PH_SWITCHBOARD_PUBLIC_URL` | The public URL of the attachment service. Without it, `http(s)://localhost:<port>`. |

Set `PUBLIC_URL` and `PH_SWITCHBOARD_PUBLIC_URL` when Switchboard runs behind a proxy or on a domain.

## Serve over HTTPS

Set `config.switchboard.server.https` in the host file:

- `true` serves HTTPS with a self-signed certificate.
- `{ keyPath: "certs/key.pem", certPath: "certs/cert.pem" }` serves your own certificate.

For one run, pass `--https`, or `--https-key-file <path>` and `--https-cert-file <path>`, after the verb.

## Turn features off

| Variable | Effect |
| --- | --- |
| `MCP_ENABLED=false` | No `reactor-mcp` at `/mcp`, even when the host lists the `mcp` plugin. |
| `DOCUMENT_MODEL_SUBGRAPHS_ENABLED=false` | No generated subgraph per document model. See [Document model subgraphs](../12-switchboard-api/03-document-model-subgraphs.md). |
| `INSPECTION_ENABLED=false` | No inspection subgraph. |

To remove a plugin's feature for good, remove the plugin from `runner.plugins`. See [Configure Switchboard](03-configure-switchboard.md).

## Load packages beyond the project

Switchboard always loads the project's own package. It loads more packages from these settings:

| Setting | Loads |
| --- | --- |
| `PH_PACKAGES` | A comma-separated list of installed packages. |
| `PH_REGISTRY_PACKAGES` | A comma-separated list of packages, fetched from the package registry at start. |
| `DYNAMIC_MODEL_LOADING=true`, or `packages: { dynamic: true }` on the host's backend | A document model the reactor doesn't have, fetched from the registry when a document of that type arrives. |
| `PH_SWITCHBOARD_PACKAGES_MODELS_ONLY`, or `packages: { modelsOnly: [...] }` in `config.switchboard` | Installed packages or package paths, for their document models only. |

The registry settings need a registry: `PH_REGISTRY_URL`, or `packageRegistryUrl` in `powerhouse.config.json`. Switchboard caches fetched packages in `.ph/registry-packages`.

A package whose document models use `defineDocumentModel`, or whose subgraphs extend `Subgraph`, needs a Switchboard from 6.3 on. A 6.2.3 Switchboard starts without that package's document models if any of them uses `defineDocumentModel`, and without its subgraphs if any of them extends `Subgraph`. It logs that `document-model` or `@powerhousedao/reactor-api` does not provide an export the package needs, such as `defineDocumentModel` or `Subgraph`.

### Load a package's document models only

A package listed in `packages.modelsOnly` gives Switchboard its document models, their upgrades, and its scalars. Switchboard doesn't load its subgraphs, processors, or pieces, also not when the package changes while Switchboard runs. Use it to accept documents of a package's types without running its code. For example, a host that stores Vetra drives without generating code:

```js
// hosts/switchboard/host.js
export default {
  // name, runner and reactor as before
  config: {
    switchboard: {
      packages: { modelsOnly: ["@powerhousedao/vetra"] },
    },
  },
};
```

Switchboard loads a package in `modelsOnly` whether `packages.list` names it or not. A package in both lists loads its models only. Write its name the same way in both lists. In a package's host, the names are found from the package, as in `packages.list`.

An entry in `modelsOnly` is an installed package's name or a path to a package, as in `packages.list`.

Only the package's own subgraphs are left out. Switchboard still serves a generated subgraph for each of its document models, unless `DOCUMENT_MODEL_SUBGRAPHS_ENABLED=false`. See [Document model subgraphs](../12-switchboard-api/03-document-model-subgraphs.md).

## The classic command

`ph switchboard`, and its alias `ph reactor`, start Switchboard the classic way. They don't read `hosts/switchboard/host.js`, they warn that they stop working in 6.4, and they name the `ph run switchboard` form of each flag. Their storage flags are in [Choose Switchboard's storage](04-choose-switchboard-storage.md). The Docker image `ph init` writes still uses `ph switchboard`. See [Deploy Switchboard with Docker](10-deploy-with-docker.md).
