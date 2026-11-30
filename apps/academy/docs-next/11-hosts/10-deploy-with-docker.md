---
title: Deploy Switchboard with Docker
description: Build the Switchboard image from the `Dockerfile` that `ph init` writes, run it against Postgres with `DATABASE_URL` and `PH_REACTOR_DATABASE_URL`, and control its migrations with `SKIP_DB_MIGRATIONS`. Read it to deploy the project's Switchboard as a container.
---

# Deploy Switchboard with Docker

The project's `Dockerfile` builds two images from a published package: `connect` and `switchboard`. This page covers `switchboard`. For the `connect` image, see [Connect runtime config](../08-connect/09-runtime-config.md).

## What the image runs

The image doesn't copy the project's source. It runs `ph init`, copies `package.json` and `pnpm-lock.yaml`, and installs the package that the `PACKAGE_NAME` build argument names with `ph install`. Publish the package before you build the image. See [Build and publish](../01-get-started/08-build-and-publish.md).

At start, `docker/switchboard-entrypoint.sh`:

1. Regenerates the Prisma client for the container's platform.
2. Runs the migrations, if `DATABASE_URL` starts with `postgres` and `SKIP_DB_MIGRATIONS` isn't `true`.
3. Runs `ph switchboard --port ${PORT:-3000}`.

The entrypoint runs the classic `ph switchboard`, so the image doesn't read `hosts/switchboard/host.js`. Its Switchboard runs the default plugins: attachments always, MCP unless `MCP_ENABLED=false`, and privacy and workflows when their environment variables turn them on. Configure it with environment variables.

## Build the image

From the project root, run:

```bash
docker build --target switchboard \
  --build-arg PACKAGE_NAME=@acme/ledger \
  --build-arg TAG=latest \
  -t acme/ledger-switchboard:1.0.0 .
```

| Build argument | Meaning |
| --- | --- |
| `PACKAGE_NAME` | The npm package to install. Without it, the image runs `pnpm install` and has none of the project's modules. |
| `TAG` | The `ph-cmd` version to install, and the release channel for `ph init`: a tag with `dev` uses the dev channel, a tag with `staging` the staging channel. Default `latest`. |

The `sync-and-publish.yml` workflow that `ph init` writes builds and pushes both images when the repository has Docker credentials.

## Run it against Postgres

Name both stores. `DATABASE_URL` holds the read models, and `PH_REACTOR_DATABASE_URL` holds the documents:

```bash
docker run -p 3000:3000 \
  -e DATABASE_URL=postgres://user:password@db:5432/ledger \
  -e PH_REACTOR_DATABASE_URL=postgres://user:password@db:5432/ledger \
  acme/ledger-switchboard:1.0.0
```

:::warning
With `DATABASE_URL` alone, documents stay in a PGlite folder inside the container, `.ph/reactor-storage`, and are gone when the container is replaced. Set `PH_REACTOR_DATABASE_URL`, or mount a volume on `/app/project/.ph`.
:::

The image sets these defaults:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | The port the entrypoint passes to `ph switchboard --port`. |
| `NODE_ENV` | `production` | Production mode. With a trace destination set, it also turns tracing on. See [Monitor Switchboard](11-monitor-switchboard.md). |
| `DATABASE_URL` | empty | The read model store. |
| `SKIP_DB_MIGRATIONS` | `false` | `true` skips the migration step. |

The migration step runs `prisma db push` with the Prisma schema of `document-drive`, then `ph switchboard --migrate`, which migrates `PH_REACTOR_DATABASE_URL`, else `DATABASE_URL`. Switchboard also migrates its reactor store when it starts. Set `SKIP_DB_MIGRATIONS=true` when a separate job runs the migrations.

## Check the container

The image's health check calls `GET /health` on `PORT` every 30 seconds. `/health` answers `OK` once Switchboard listens. For a readiness probe, use `GET /ready`, which answers `503` with `starting` until Switchboard has finished starting, then `200` with `OK`.

## Set the rest of the configuration

- In production, signed attachment downloads need `PH_ATTACHMENT_URL_SIGNING_SECRET`. See [Store attachments](../09-attachments/05-store-attachments.md).
- Behind a domain, set `PUBLIC_URL` and `PH_SWITCHBOARD_PUBLIC_URL`. See [Run Switchboard on its own](05-run-switchboard-on-its-own.md).
- Every variable is in [Switchboard environment variables](13-switchboard-environment-variables.md).
