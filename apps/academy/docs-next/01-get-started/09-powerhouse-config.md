---
title: "`powerhouse.config.json` reference"
description: "The keys of `powerhouse.config.json`, with each key's type, default, what reads it, and the page that covers it. Read it to look up a key, or to find which keys still work in a project with host files."
---

# `powerhouse.config.json` reference

`powerhouse.config.json` at the project root holds the project's settings. `ph init` writes it, and you edit it. Every key is optional: `ph` fills in the defaults below for a key the file leaves out. The JSON schema that `$schema` names lists every key, so an editor flags one it doesn't know.

`ph init` writes `$schema`, the four module folders, `studio.port`, `reactor.port`, `vetra.connectPort`, `assistant.port`, `packages`, `packageRegistryUrl` and `connect`. The host files in `hosts/` read some keys too. See [How hosts work](../11-hosts/01-how-hosts-work.md).

## Project and modules

| Key | Type | Default | What it does | Page |
| --- | --- | --- | --- | --- |
| `$schema` | string | | The URL of the JSON schema, for autocomplete in an editor. | |
| `documentModelsDir` | string | `./document-models` | The folder of the document models. `ph generate` and `ph model` read it. | [Project layout](03-project-layout.md) |
| `editorsDir` | string | `./editors` | The folder of the editors and drive apps. | [Project layout](03-project-layout.md) |
| `processorsDir` | string | `./processors` | The folder of the processors. | [Project layout](03-project-layout.md) |
| `subgraphsDir` | string | `./subgraphs` | The folder of the subgraphs. | [Project layout](03-project-layout.md) |
| `agentsMd.autoUpdate` | boolean | `true` | `false` stops `ph vetra` and `ph run vetra` from rewriting the Powerhouse block of `AGENTS.md`. | [Run the project](04-run-the-project.md) |
| `logLevel`, `importScriptsDir`, `skipFormat`, `interactive`, `watch` | | | The schema accepts these keys. No `ph` command at this version reads them from the file. | |

## Ports

| Key | Type | Default | What it does | Page |
| --- | --- | --- | --- | --- |
| `reactor.port` | number | `4001` | Switchboard's port. `hosts/switchboard/host.js` reads it, and Vetra's Switchboard takes it from there. `ph vetra --switchboard-port` overrides it. | [Run the project](04-run-the-project.md) |
| `vetra.connectPort` | integer | `3001` | Vetra Studio's port. `hosts/vetra/host.js` reads it. `ph vetra --connect-port` overrides it. | [Run the project](04-run-the-project.md) |
| `studio.port` | number | `3000` | The port of the project's Connect, which `ph run connect` starts. `hosts/connect/host.js` reads it. | [How hosts work](../11-hosts/01-how-hosts-work.md) |
| `assistant.port` | integer | `4910` | The port of the `assistant` host's chat-completions API. `hosts/assistant/host.js` reads it. | [The `assistant` and `cli` hosts](../11-hosts/08-assistant-and-cli-hosts.md) |
| `switchboard.port` | number | | The port of the `switchboard` binary of `@powerhousedao/switchboard`. `PORT` wins over it. `ph` commands don't read it. | [Run Switchboard on its own](../11-hosts/05-run-switchboard-on-its-own.md) |

`ph init` writes these three keys with ports derived from the project name, so two projects can run at the same time. The defaults in the table apply only when a key is missing from the file.

## Switchboard

| Key | Type | Default | What it does | Page |
| --- | --- | --- | --- | --- |
| `reactor.keyframes` | object | A keyframe every 10 revisions, all kept | How often the reactor writes a keyframe of a document, and how many it keeps. `default` holds `interval` and `keep`. `types` holds rules by document type. `PH_KEYFRAMES` overrides it. | [Manage keyframes](../11-hosts/06-manage-keyframes.md) |
| `auth.enabled` | boolean | `false` | Turns on Switchboard's authorization. `AUTH_ENABLED` wins over it. | [Check the caller in a subgraph](../06-subgraphs/04-authorization.md) |
| `auth.admins` | string array | `[]` | The admin addresses. `ADMINS` wins over it. An `auth` block must hold `admins`. | [Check the caller in a subgraph](../06-subgraphs/04-authorization.md) |
| `workflows.enabled` | boolean | | Turns workflows on for a switchboard host without `runner.plugins`, and for a Connect without them, where `connect.app.workflowsEnabled` falls back to it. A host that lists plugins turns them on with `@powerhousedao/switchboard/plugins/workflows`, and Connect with `@powerhousedao/connect/plugins/workflows`. `PH_WORKFLOWS_ENABLED` overrides it for the reactor. | [Turn on workflows](../10-workflows/02-turn-on-workflows.md) |

## Packages and the registry

| Key | Type | Default | What it does | Page |
| --- | --- | --- | --- | --- |
| `packages` | array | `[]` | The Powerhouse packages the project loads. Each entry has `packageName`, and optionally `version`, `provider` (`npm`, `github`, `local` or `registry`) and `url`. `ph install` and `ph uninstall` write it, and `ph list` prints it. | [Build and publish a package](08-build-and-publish.md) |
| `packageRegistryUrl` | string | `https://registry.vetra.io` | The package registry. `ph install`, `ph publish`, `ph unpublish` and `ph registry-login` use it after `--registry` and `PH_REGISTRY_URL`. `ph install --registry <url>` writes the URL here. Without `--registry`, `ph install` writes the registry it used only when the key is missing. Switchboard installs packages at runtime from it, and Connect's package manager reads it. | [Build and publish a package](08-build-and-publish.md), [Install packages at runtime](../12-switchboard-api/05-install-packages-at-runtime.md) |

## Vetra

| Key | Type | Default | What it does | Page |
| --- | --- | --- | --- | --- |
| `vetra.previewDrive.app` | string | | The id of the drive app that the Vetra Preview drive opens in. Without it, the drive keeps its current drive app. | [Work with documents](05-work-with-documents.md) |
| `vetra.driveUrl`, `vetra.driveId` | string | | A remote Vetra drive, which `ph init --remote-drive` writes. Only the classic `ph vetra` of a project without `hosts/vetra/host.js` reads `vetra.driveUrl`. With the host, pass `ph vetra --remote-drive <url>`. | [Run the project](04-run-the-project.md) |

## Connect

| Key | Type | Default | What it does | Page |
| --- | --- | --- | --- | --- |
| `connect` | object | Connect's defaults | Connect's settings: branding, features, drives, the reactor's protocol settings, and more. `ph build` and the Connect hosts copy it into Connect's runtime config. | [Connect runtime config](../08-connect/09-runtime-config.md) |

## Keys the host files replace

Only the classic commands read these keys: `ph switchboard`, `ph connect`, and `ph vetra` in a project without `hosts/vetra/host.js`. The host files don't, and `ph` 6.4 refuses them. Set the value in the host file instead.

| Key | Set instead | What `ph migrate` does |
| --- | --- | --- |
| `reactor.https` | `config.switchboard.server.https` in `hosts/switchboard/host.js` | Moves the value. See [Configure Switchboard](../11-hosts/03-configure-switchboard.md). |
| `reactor.storage` | `reactor.backends.<name>.storage` in `hosts/switchboard/host.js` | Leaves it for you to move, because moving it changes where the reactor keeps its data. See [Choose Switchboard's storage](../11-hosts/04-choose-switchboard-storage.md). |
| `switchboard.database.url` | `reactor.backends.<name>.storage.url` in `hosts/switchboard/host.js` | Leaves it for you to move, as `reactor.storage`. |
| `studio.host` | `runner.host` in `hosts/connect/host.js` | Moves the value. |
| `studio.openBrowser` | `runner.openBrowser` in `hosts/connect/host.js` | Moves the value. |
| `studio.https` | No host setting: the `connect` host serves HTTP | Removes `false`. Keeps `true` and says why. |
