---
title: Switchboard environment variables
description: Reference of the environment variables a project owner sets on Switchboard, with their values and defaults, for its server, storage, features, packages, protocol, authentication, outgoing sync, attachments, privacy, and monitoring. Read it to configure a deployed Switchboard.
---

# Switchboard environment variables

Switchboard reads these variables when it starts, from the shell and from the project's `.env`, where the shell wins. `.env.local` isn't read. `PH_NO_DOTENV=1` turns `.env` off. The monitoring variables are the exception: under `ph run`, set them in the shell.

Under `ph run switchboard`, a variable wins over `config.switchboard` in the host file. The host file's `reactor` block wins over the variables for storage and protocol, and its `runner` options and the arguments after the verb win over the variables. See [Configure Switchboard](03-configure-switchboard.md).

A boolean variable is on only when its value is `true`, unless its row says otherwise.

## Server

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` in the Docker image | The port the Docker image's entrypoint passes to `ph switchboard --port`. `ph run switchboard` takes its port from the host file or `--port` instead. |
| `BASE_PATH` | `/` | A route prefix for GraphQL, the explorer, package routes, and webhooks. |
| `PUBLIC_URL` | unset | The origin in webhook URLs. A bare domain gets `https://`. Without it, `RENDER_EXTERNAL_URL`, then `HEROKU_APP_DEFAULT_DOMAIN_NAME`. |
| `PH_SWITCHBOARD_PUBLIC_URL` | `http(s)://localhost:<port>` | The public URL of the attachment service. |
| `LOG_LEVEL` | `info` | `verbose`, `debug`, `info`, `warn` or `error`. |

## Storage

See [Choose Switchboard's storage](04-choose-switchboard-storage.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `PH_REACTOR_DATABASE_URL` | `.ph/reactor-storage` | The reactor store, which holds documents: a Postgres URL or a PGlite folder. |
| `DATABASE_URL` | `.ph/read-storage` | The read model store: a Postgres URL or a PGlite folder. |
| `PH_SWITCHBOARD_DATABASE_URL` | unset | Both stores, where the two preceding variables are unset. |
| `PH_USER_DATA_DIR` | the project root | The root of the `.ph` folder: stores, keys, and run records. |
| `PH_KEYFRAMES` | unset | Keyframe rules as JSON. They replace `reactor.keyframes` whole. See [Manage keyframes](06-manage-keyframes.md). |

## Features

| Variable | Default | Meaning |
| --- | --- | --- |
| `MCP_ENABLED` | on | `false` removes `reactor-mcp` at `/mcp`, even when the host lists the `mcp` plugin. |
| `PH_WORKFLOWS_ENABLED` | off | `true` or `1` runs workflows on a Switchboard without a host file. `false` or `0` turns them off on any Switchboard. See [Turn on workflows](../10-workflows/02-turn-on-workflows.md). |
| `DOCUMENT_MODEL_SUBGRAPHS_ENABLED` | on | `false` removes the subgraph Switchboard generates for each document model. |
| `INSPECTION_ENABLED` | on | `false` removes the inspection subgraph. |
| `INSPECTION_ADMIN_ENABLED` | off | `true` serves the `inspection-admin` subgraph, which `ph keyframes` uses. |

## Packages

| Variable | Default | Meaning |
| --- | --- | --- |
| `PH_PACKAGES` | unset | A comma-separated list of installed packages to load, beside the project's own. |
| `PH_REGISTRY_URL` | `packageRegistryUrl` of `powerhouse.config.json` | The package registry. |
| `PH_REGISTRY_PACKAGES` | unset | A comma-separated list of packages to fetch from the registry at start. |
| `PH_SWITCHBOARD_PACKAGES_MODELS_ONLY` | unset | A comma-separated list of installed packages or package paths to load for their document models only, without their subgraphs, processors, or pieces. See [Load a package's document models only](05-run-switchboard-on-its-own.md#load-a-packages-document-models-only). |
| `DYNAMIC_MODEL_LOADING` | off | `true` fetches a document model the reactor doesn't have from the registry when a document of that type arrives. |

## Protocol

In a project with host files, set these in `connect.reactor` of `powerhouse.config.json` instead, which both Connect and Switchboard read. A variable that contradicts the host's `reactor.protocol` fails the start.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CREATE_SIGNATURE_POLICY` | `v2-required` | What new documents are created as: `v2-required` or `legacy`. Without a signer, Switchboard creates `legacy` documents and logs a warning. |
| `REACTOR_UNDO_V3` | on | `false` makes new documents base-reducer 2. Any other value, empty included, leaves it on. With it off, Switchboard doesn't announce base-reducer 3, so peers hold their base-reducer 3 documents from it. |
| `REACTOR_UNSUPPORTED_STORED_DOCUMENTS` | `refuse` | What Switchboard does with stored documents whose protocol version this build doesn't run: `refuse` to start, or start with them `read-only`. |

## Authentication

These variables win over `auth` in `config.switchboard` and in `powerhouse.config.json`. What each policy allows is in [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `AUTH_ENABLED` | off | Turns authentication on: only admins pass the checks. With it off and document permissions off, every caller passes every check. |
| `ADMINS` | none | A comma-separated list of admin addresses, compared in lowercase. |
| `DOCUMENT_PERMISSIONS_ENABLED` | off | Decides access per document instead of admins only. Needs authentication on. |
| `DEFAULT_PROTECTION` | off | With document permissions on, treats a document with no protection setting as protected. |
| `RESOLVE_CALLER_IDENTITY` | `AUTH_ENABLED` | Reads the caller's bearer token and fills in the caller, independent of `AUTH_ENABLED`. |
| `REQUIRE_AUTHENTICATED_CALLER` | off | Refuses anonymous callers with `401` before any subgraph sees the request. Needs caller identity on. |
| `REQUIRE_AUTHENTICATED_CALLER_EXEMPT_PATHS` | none | A comma-separated list of paths that stay open to anonymous callers. Each is matched against the whole path. Needs `REQUIRE_AUTHENTICATED_CALLER`. |
| `ATTACHMENT_READS_FOLLOW_DOCUMENT_POLICY` | off | Decides an attachment read by the policy of the document that references it. |

A `ph run` switchboard checks credentials at the project's Renown (`auth.renown.url` of its `powerhouse.config.json`) unless `RENOWN_URL`, its host's `config.switchboard.auth.renown.url`, or the config file the host names sets one.

## Outgoing sync

The variable sets `sync.session` of `config.switchboard`. `sync.projectDir`, the project whose founding key signs, has no variable: unless the host file names one, it is the project `ph run` runs in, or the working directory.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PH_SWITCHBOARD_SYNC_SESSION` | unset | `data-folder`: outgoing sync signs as the app's founding key (`.ph/app.key.json` of the project, `sync.projectDir`) under a credential labelled `sync` that a person approves once at Renown's console (`syncSessionApproval`), kept in this switchboard's data folder. Until then, and for a project without a founding key, the sync goes anonymous. Unset, the sync goes anonymous: the switchboard's own key never signs it. |

The approval needs renown.id 2.1.0 or later, whose console signs the `sync` label. Switchboard keeps no credential with another label, and `syncSessionStatus` says why in `reason`.

Renown's console doesn't renew the credential yet. While the wallet holds a live credential for the founding key, the console hands that one back, so a renewal asked in its last week reports the credential unchanged, with `renewal: "console-cannot-renew-yet"`. Once it has ended, approve again and the console signs a new one. Withdrawing it at the switchboard with `ph credentials withdraw` stops the sync at once, and an approval before its end then comes back `withdrawn`.

## Attachments

`PH_ATTACHMENT_STORAGE`, its storage settings, and `PH_ATTACHMENT_URL_SIGNING_SECRET` are in [Store attachments](../09-attachments/05-store-attachments.md).

## Privacy

`PH_PRIVACY_ENABLED`, `PH_PRIVACY_DEPLOYMENT_SECRET` and the `PH_PRIVACY_*` timings are in [Handle privacy requests](12-handle-privacy-requests.md).

## Monitoring

`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_METRIC_EXPORT_INTERVAL`, `OTEL_SERVICE_NAME`, `ENABLE_TRACING`, `TEMPO_ENDPOINT`, `TENANT_ID`, the `SENTRY_*` and the `PYROSCOPE_*` variables are in [Monitor Switchboard](11-monitor-switchboard.md).
