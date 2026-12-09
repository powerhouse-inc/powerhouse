---
title: Connect runtime config
description: The `connect` block of `powerhouse.config.json`, every key and its default, and how to set a value with `ph connect config`, `ph connect build`, or `PH_CONNECT_CONFIG_JSON`. Read it to configure Connect's drives, registry, analytics, or base path without code.
---

# Connect runtime config

Connect reads its runtime settings from one file, `powerhouse.config.json`. You edit the source in the project root. `ph connect build` writes a built copy into its output folder, `.ph/connect-build/dist/` by default. Vetra Studio serves a copy it merges from the source. Connect fetches the copy once at boot and reads no environment variables for its settings. A reload of the tab picks up a changed copy.

## Keys of the `connect` block

Every key is optional. A missing key takes the default.

| Key | What it sets | Default |
| --- | --- | --- |
| `branding.*`, `home.background`, `drives.icons` | Name, icons, loading image, and home background. See [Theme and brand Connect](08-styles-and-branding.md). | |
| `app.logLevel` | The level of Connect's logger in the browser: `debug`, `info`, `warn` or `error`. | `"info"` |
| `app.basePath` | The path Connect is served under, such as `/connect`. Set it with `ph connect build --base`. | `"/"` |
| `app.offline` | A precaching service worker, so Connect's app shell works offline. `false` builds none and unregisters one already installed. | `true` |
| `app.studioMode` | Builder features: Connect loads the Vetra package and offers document models as documents to create. `ph vetra` and `ph connect studio` turn it on. | `false` |
| `app.cookieBanner` | The analytics cookie banner on a first visit, when Sentry or OpenPanel is active. `false` shows none and keeps consent rejected. `ph vetra` turns it off. | `true` |
| `app.workflowsEnabled` | Loads `@powerhousedao/workflow`: workflow and connection documents, their editors, and Workflow Studio. Falls back to the top-level `workflows.enabled`. | `false` |
| `ai.assistantEnabled` | The in-browser AI assistant, which talks to an OpenAI-compatible endpoint the user configures. | `false` |
| `packages.externalEnabled` | `false` refuses every package the build didn't bundle. | `true` |
| `packages.liveReload` | Follows the static-mode `/__packages` channel, so published packages reach an open tab without a reload. Needs hosting that serves that channel. | `false` |
| `drives.allowAddDrive` | The add-drive control. | `true` |
| `drives.defaultDrives` | Drives Connect adds on first load. A remote entry is `{ url, name?, icon? }`. A local entry is `{ local: true, id, name?, icon?, app? }`. | `[]` |
| `drives.preserveStrategy` | What happens when `defaultDrives` changes between deploys: `"preserve-all"` leaves the user's drives untouched, and `"preserve-by-url-and-detach"` detaches removed default drives. | unset |
| `drives.sections.remote`, `drives.sections.local` | `enabled`, `allowAdd` and `allowDelete` for each sidebar section of drives. | all `true` |
| `renown.*` | Sign-in. See [Reactor and sign-in settings](10-reactor-and-sign-in-settings.md). | `url`: `"https://www.renown.id"` |
| `sentry.dsn`, `sentry.env`, `sentry.tracing` | Sentry error tracking. `dsn: null` turns Sentry off, and Connect never loads its SDK. | `null`, `"dev"`, `false` |
| `openPanel.clientId`, `openPanel.apiUrl`, `openPanel.trackUiEvents`, `openPanel.trackOperations` | OpenPanel analytics. An empty `clientId` turns it off. Without `apiUrl`, Connect uses OpenPanel's hosted API. | `""`, unset, `true`, `true` |
| `instance.namespace`, `instance.reactorWorker`, `instance.multiReactor` | The storage and shared-worker namespace, the reactor in a shared worker instead of the main thread, and multi-reactor routing. An `instance` block you write needs `namespace` and `reactorWorker`. | `null`, `false`, `false` |
| `reactor.*` | Feature flags and document policies. See [Reactor and sign-in settings](10-reactor-and-sign-in-settings.md). | |
| `pwa` | Overrides of the installed app's manifest and service worker, applied at build time. See [Configure the installed app](#configure-the-installed-app). | unset |

- The top-level `packages` lists the packages to load, and `packageRegistryUrl` names the registry. Switchboard, `ph install` and `ph publish` read them too.
- Some keys belong to a Connect plugin, such as `drives.sections` to the generic plugin and `sentry.dsn` to the Sentry plugin. In a host that lists its plugins, a key whose plugin is missing has no effect. The list is in [Hosts and Connect plugins](12-hosts-and-plugins.md).

## Set a value

| Way | Writes | Use it for |
| --- | --- | --- |
| Edit `powerhouse.config.json` | The source | A change you commit. |
| `ph connect config` | The source and the built copy | A change that takes effect on the next reload, without a rebuild. |
| `ph connect build` with a value | The built copy | A one-off value at build time, such as a base path in CI. |
| `ph install --registry <url>` | `packageRegistryUrl` in the source | Another package registry. Without `--registry`, `ph install` writes the registry it used only when `packageRegistryUrl` is missing. |
| `PH_CONNECT_CONFIG_JSON` | The built copy, at container start | Values per deployment. See [Override values at deploy time](#override-values-at-deploy-time). |

`ph connect build` merges the layers in this order, the last winning: Connect's defaults, the source `connect` block, `--json`, the single-field flags, then a positional `<key> <value>`, as in `ph connect build connect.renown.url https://renown.staging.example`. A layer can set part of a value, and missing leaves fall back to the layer below. An array replaces the one below it.

`ph connect config` has four modes, which don't combine:

- `ph connect config` prints the effective `connect` block: the defaults merged with the source.
- `ph connect config connect.renown.url`, or `--get connect.renown.url`, prints one value.
- `ph connect config <key> <value>`, or a field flag such as `--app-name "Acme"`, sets one value. The command validates it against the schema and writes the source and the built copy. It skips the built copy when there is none yet. `true`, `false` and numbers parse as such. Arrays and objects need `--json`.
- `ph connect config --json '<patch>'` sets several values.

The top-level `packageRegistryUrl` works as a key too: `ph connect config packageRegistryUrl` prints it, and `ph connect config packageRegistryUrl <url>` sets it.

The built copy that `ph connect config` writes is `powerhouse.config.json` in `.ph/connect-build/dist/`. For a build in another folder, such as one made with `ph connect build --outDir build/connect`, name that folder with `--dist-dir build/connect`, or set `PH_CONNECT_OUTDIR`. `--dist-dir` wins over the variable.

`--json`, for both `ph connect config` and `ph connect build`, takes the `connect` block without the `connect` wrapper, as nested objects. It also accepts a top-level `packageRegistryUrl`. An unknown key, a `connect` wrapper, a dotted key or a wrong type fails the command:

```bash
ph connect build --json '{"app":{"workflowsEnabled":true},"drives":{"defaultDrives":[{"url":"http://localhost:4001/d/my-workflows","name":"My workflows"}]}}'
```

- `--base` is build-time. `ph connect build --base /connect` writes `app.basePath` and builds the asset URLs for it. `ph connect config` refuses `--base`.
- `ph connect build --dynamic-base` builds one bundle that serves under any path.
- `ph connect build <key>` without a value fails. To read a value, run `ph connect config <key>`.
- `ph connect build` applies `--base`, `--log-level`, `--default-drives-url` and `--drive-preserve-strategy` only when you pass them.
- Run `ph connect config --help` and `ph connect build --help` for every field flag.

## Override values at deploy time

The Connect image Powerhouse publishes, `ghcr.io/powerhouse-inc/powerhouse/connect`, reads `PH_CONNECT_CONFIG_JSON` at container start and merges it into the built copy:

```bash
docker run \
  -e PH_CONNECT_CONFIG_JSON='{"connect":{"renown":{"url":"https://renown.staging.example"},"app":{"logLevel":"debug"}}}' \
  ghcr.io/powerhouse-inc/powerhouse/connect:<tag>
```

- The variable holds a whole `powerhouse.config.json`, with the `connect` wrapper.
- A concrete value wins over the built copy, `false`, `""`, `[]` and `0` included. A `null` leaf or a missing key keeps the built value.
- The entrypoint drops `connect.app.basePath`, because the base path is built into the asset URLs. The image takes `PH_CONNECT_BASE_PATH` for nginx instead.
- Invalid JSON, or JSON that isn't an object, stops the container with an error.
- The `docker/` files `ph init` writes don't read `PH_CONNECT_CONFIG_JSON`. Their Dockerfile builds Connect with `ph connect build --base` from the `PH_CONNECT_BASE_PATH` build argument.

## Common changes

- To use another package registry, run `ph connect config --packages-registry https://my.registry`.
- To serve Connect under a path, run `ph connect build --base /connect`.
- To add remote default drives, run `ph connect config --default-drives-url "https://a.example/d/one,https://b.example/d/two"`. The flag writes remote entries only.
- To give every user a local drive, add a local entry to `connect.drives.defaultDrives`, such as `{ "local": true, "id": "my-drive", "name": "My Drive", "app": "todo-drive" }`. On first boot Connect creates the drive with that id and opens it in that drive app. Later boots skip it. Other ways to pick a drive's drive app are in [Attach a drive app to a drive](../05-drive-apps/03-attach-an-app-to-a-drive.md).
- To send errors to Sentry, set `connect.sentry.dsn`, `env` and `tracing`. The build sets the Sentry release tag, from the `WORKSPACE_VERSION` environment variable when it is set.
- To turn on OpenPanel, set `connect.openPanel.clientId`, and `apiUrl` for a self-hosted OpenPanel. Connect sends events only after the user accepts analytics cookies. These values win over the build-time `PH_CONNECT_OPENPANEL_*` variables.

## Keys that act at build time

- `branding.favicon` is a build input. See [Theme and brand Connect](08-styles-and-branding.md).
- Only `ph connect build` reads `pwa`. It merges into `manifest.webmanifest` and the service worker, with the packages' `pwa` fragments. Connect never reads it at runtime, so a change in the built copy or in `PH_CONNECT_CONFIG_JSON` has no effect. The manifest's `categories` come from the `category` field of each `powerhouse.manifest.json`.
- A package installed at runtime adds its manifest members and caching rules without a rebuild. It can't change `start_url` or `scope`.
- `app.offline` acts at both times. The build emits a precaching service worker or one that removes itself. At boot, Connect registers or unregisters the worker. Setting it `false` at deploy time unregisters the worker on the next load. Setting it `true` can't add a worker the build didn't emit.

## Configure the installed app

`connect.pwa` changes the web-app manifest and the service worker of the installed Connect. `ph connect build` applies it only when `app.offline` is `true`.

```json
{
  "connect": {
    "pwa": {
      "manifest": {
        "short_name": "Acme",
        "theme_color": "#0f172a",
        "file_handlers": [{ "accept": { "application/json": [".acme"] } }]
      },
      "maximumFileSizeToCacheInBytes": 10000000
    }
  }
}
```

- `manifest` takes `name`, `short_name`, `description`, `theme_color`, `background_color`, `display`, `start_url`, `scope`, `icons`, `file_handlers` and `launch_handler`. A value you set replaces Connect's.
- The arrays add to Connect's own: `icons`, `file_handlers`, `globPatterns`, `globIgnores`, `runtimeCaching` and `navigateFallbackDenylist`. Duplicate entries are dropped, except in `runtimeCaching`, which keeps every rule. `maximumFileSizeToCacheInBytes` takes the largest value set.
- Connect's own file handler, for `.phd` and `.phdm`, comes first. Browsers use the first handler registered for an extension, so another handler can't take those extensions.
- A file handler declares `accept`, and optionally `icons` and `launch_type`. It has no `action`: every handler opens Connect at its root. Each extension starts with `.`.
- `launch_handler` is `{ "client_mode": "focus-existing" }` unless you set it.
- `runtimeCaching` rules come after Connect's rules. The first rule that matches a URL wins, so a rule can't replace Connect's rule for the same URL.
- A package sets the same block as `pwa` in its `powerhouse.manifest.json`. The project's `connect.pwa` wins over a package's values.
- `globPatterns`, `globIgnores` and `maximumFileSizeToCacheInBytes` set what the build precaches. A package installed at runtime can't change them.
