# Switchboard

A powerful document-driven server that provides a unified API for managing and serving document models, drives, and reactors in the Powerhouse ecosystem.

## 🚀 Features

- **Document Model Management**: Serve and manage document models with GraphQL API
- **Document Drive Support**: Handle document drives with filesystem and PostgreSQL storage
- **Reactor Integration**: Built-in support for Powerhouse reactors
- **Flexible Storage**: Support for filesystem, PostgreSQL, and Redis caching
- **Docker Ready**: Containerized deployment with comprehensive environment configuration
- **Authentication**: Configurable authentication with guest, user, and admin roles
- **HTTPS Support**: Built-in HTTPS server with custom certificates
- **Profiling**: Integration with Pyroscope for performance monitoring
- **Error Tracking**: Sentry integration for error monitoring and reporting
- **Observability**: Unified OpenTelemetry tracing + metrics bootstrap, with optional Sentry APM bridging (same trace IDs in Tempo and Sentry)

## 📦 Installation

### Prerequisites

- Node.js 22+
- pnpm (recommended) or npm
- Redis (optional, for caching)
- PostgreSQL (optional, for persistent storage)

### Local Development

```bash
# Clone the repository
git clone https://github.com/powerhouse-inc/powerhouse.git
cd powerhouse

# Install dependencies
pnpm install

# Build the switchboard
pnpm --filter @powerhousedao/switchboard build

# Start in development mode
pnpm --filter @powerhousedao/switchboard dev
```

### Local Development (PostgreSQL)

1. **Start the PostgreSQL database using reactor's Docker Compose:**

```bash
# From the repository root, start the database
docker compose -f packages/reactor/docker-compose.yml up -d
```

This starts:

- PostgreSQL on port `5433` (mapped from container port 5432)
- Adminer (database UI) on port `8080`

2. **Run database migrations:**

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/reactor" pnpm migrate
```

3. **Start switchboard with the PostgreSQL database URL:**

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/reactor" pnpm start
```

4. **(Optional) Access the database UI:**
   - Open http://localhost:8080
   - System: PostgreSQL
   - Server: postgres
   - Username: postgres
   - Password: postgres
   - Database: reactor

5. **(Optional) Stop the Database**

```bash
docker compose -f packages/reactor/docker-compose.yml down

# To also remove the data volume:
docker compose -f packages/reactor/docker-compose.yml down -v
```

### Global Installation

```bash
# Install globally
npm install -g @powerhousedao/switchboard

# Or using pnpm
pnpm add -g @powerhousedao/switchboard
```

## 🏃‍♂️ Quick Start

## ⚙️ Configuration

### Environment Variables

| Variable                         | Description                                                                    | Default               |
| -------------------------------- | ------------------------------------------------------------------------------ | --------------------- |
| `PORT`                           | Server port. The bare `switchboard` bin reads `PH_SWITCHBOARD_PORT` instead    | `4001`                |
| `DATABASE_URL`                   | Postgres URL of the read model                                                 | `./.ph/read-storage`  |
| `PH_REACTOR_DATABASE_URL`        | Postgres URL of the reactor store                                              | PGlite                |
| `REACTOR_DB_POOL_SIZE_HOST`      | Reactor host Postgres pool size                                                | `16`                  |
| `REDIS_URL`                      | Redis connection URL                                                           | -                     |
| `REDIS_TLS_URL`                  | Redis TLS connection URL                                                       | -                     |
| `PYROSCOPE_SERVER_ADDRESS`       | Pyroscope server address                                                       | -                     |
| `MCP_ENABLED`                    | `false` keeps `/mcp` unmounted                                                 | `true`                |
| `INSPECTION_ENABLED`             | `false` keeps inspection unmounted                                             | `true`                |
| `PH_INSPECTION_CALLS_PER_MINUTE` | `validateDocument`/`driveIntegrity` calls per caller per minute; admins exempt | `6`                   |
| `PH_HOST_VALIDATION`             | `refuse` leaves out a model host validation flags; `log` serves it             | `log`                 |

`PH_SWITCHBOARD_DATABASE_URL` is an older name that is still read: the reactor store falls back to it when `PH_REACTOR_DATABASE_URL` is unset, and the read model when `DATABASE_URL` is unset. The public URL is `PUBLIC_URL`, the URL clients reach this switchboard at: bearers must name it, it is the OAuth issuer (host session tokens are issued off loopback only with it) and the origin of webhook URLs, and with it the credential and OAuth routes' limits read `X-Forwarded-For`. `PH_SWITCHBOARD_PUBLIC_URL` is the address of the attachment service, which is this switchboard; when `PUBLIC_URL` is unset, bearers and enrolments must name it too, and nothing else comes with it. A switchboard reached over a network should set one of them: without either it takes the name each request gives. Without `PUBLIC_URL` it says at boot what it runs without (at `warn` when it listens beyond loopback). `PUBLIC_URL_ALIASES` lists the other names it answers under, as comma-separated origins: a bearer may name any of them. An entry with a wildcard or a path, or one that does not parse as an origin, stops the boot.

See [Observability](#observability) below for Sentry and OpenTelemetry variables.

### Executor Worker Pool

By default the reactor executes jobs on a single in-process executor. Setting
`REACTOR_WORKERS` to a value greater than 0 moves job execution into N
`node:worker_threads` workers; jobs route to a worker stickily by document id,
and each worker opens its own Postgres pool.

| Variable                        | Description                                                    | Default |
| ------------------------------- | -------------------------------------------------------------- | ------- |
| `REACTOR_WORKERS`               | Executor worker threads: a number (0 = in-process) or `auto`   | `0`     |
| `REACTOR_DB_POOL_SIZE_WORKER`   | Per-worker Postgres pool size                                  | `2`     |
| `REACTOR_DB_ACQUIRE_TIMEOUT_MS` | Pool connection acquire timeout (ms)                           | `5000`  |

`REACTOR_WORKERS=auto` lets the runtime size the pool from the machine's
available cores (`os.availableParallelism()`, which respects container CPU
limits): `max(1, min(8, cores - 2))`. Two cores stay reserved for the host
event loop and the cap keeps the worker connection budget bounded; `auto`
always enables worker mode with at least one worker.

Requirements when `REACTOR_WORKERS > 0`:

- **Postgres only.** The reactor database must be a `postgres://` URL with
  explicit credentials (`PH_REACTOR_DATABASE_URL` or
  `PH_SWITCHBOARD_DATABASE_URL`). PGlite cannot be shared across threads,
  so switchboard refuses to start on local PGlite storage.
- **Built packages only.** Worker threads import document models by file path,
  so every configured package needs a built `document-models` entry. `dev`
  mode (Vite-loaded models, e.g. `ph dev`) is rejected.
- **Connection budget.** Total Postgres connections are roughly
  `REACTOR_DB_POOL_SIZE_HOST + REACTOR_WORKERS x REACTOR_DB_POOL_SIZE_WORKER`;
  keep this under the server's `max_connections`. Behind a connection pooler,
  check it against the pooler's client limit as well — and note that in
  transaction pooling mode the pooler multiplexes those clients onto a smaller
  set of server connections, so `reactor.db.pool.waiting` can read 0 while
  requests queue one layer down.

Example:

```bash
PH_SWITCHBOARD_DATABASE_URL=postgres://reactor:reactor@localhost:5433/switchboard \
REACTOR_WORKERS=4 \
ph switchboard
```

The same settings are available programmatically via
`startSwitchboard({ workers: { executor: { count, poolSize, acquireTimeoutMs } } })`.
`startSwitchboard` reads only its config: map the environment with
`switchboardConfigFromEnv` (`@powerhousedao/switchboard/config/env`) and lay
your own layer over it with `callerOverEnv` (`@powerhousedao/switchboard/config`)
to keep the environment variables working.

### Projection Worker

By default the built-in `document-view` and `document-indexer` read models
index on the host event loop. Setting `REACTOR_PROJECTION_WORKER=1` moves them
into one `node:worker_threads` worker with its own Postgres pool; every other
read model (drive nodes, attachment references, subscriptions, processors)
stays on the host and still runs after the worker has indexed each job.

| Variable                          | Description                                               | Default |
| --------------------------------- | --------------------------------------------------------- | ------- |
| `REACTOR_PROJECTION_WORKER`       | Run the built-in read models in a worker thread (`1`/`0`) | `0`     |
| `REACTOR_DB_POOL_SIZE_PROJECTION` | Projection worker Postgres pool size                      | `8`     |

The projection worker has the same requirements as the executor worker pool:
a `postgres://` reactor database with explicit credentials, built packages
(no `dev` mode), and it adds `REACTOR_DB_POOL_SIZE_PROJECTION` connections
to the budget above. It can be enabled with or without `REACTOR_WORKERS`. If
the worker thread dies, switchboard logs the failure and sends itself
`SIGTERM` so the supervisor restarts a healthy process. If the worker cannot
initialize at all — an unreachable database, an exhausted pooler, an
unmigrated schema — boot fails immediately with the worker's own error and
exits non-zero instead of waiting out the init timeout.

Programmatically: `startSwitchboard({ workers: { projection: { enabled, poolSize } } })`.

### Creation Signature Policy

| Variable                  | Description                                                  | Default       |
| ------------------------- | ------------------------------------------------------------ | ------------- |
| `CREATE_SIGNATURE_POLICY` | What new documents are created as: `legacy` or `v2-required` | `v2-required` |

A v2-required document accepts only v2 action signatures and takes a
content-addressed id. Set `legacy` while any reactor that syncs with this one
predates v2-required documents. It only decides what new documents are born
as; existing documents keep their policy, and it does not change what the
switchboard accepts. Without a Renown identity the switchboard has no signer,
so it creates legacy documents and logs a warning. A default drive configured
with a fixed `id` is always created legacy.

### Stored Documents This Build Does Not Run

| Variable                               | Description                                                                            | Default  |
| -------------------------------------- | -------------------------------------------------------------------------------------- | -------- |
| `REACTOR_UNSUPPORTED_STORED_DOCUMENTS` | Stored documents at protocol versions this build does not run: `refuse` or `read-only` | `refuse` |

Before it starts, the reactor reads the protocol versions its stored documents
were created with. If this build does not run one of them, for example after a
rollback, switchboard logs this and exits with code 1:

```
Refusing to start: 12 stored document(s) require base-reducer 3, which this switchboard does not run. Either start a switchboard build that runs base-reducer 3, or set REACTOR_UNSUPPORTED_STORED_DOCUMENTS=read-only to start with those documents read-only.
```

With `read-only` it starts and logs a warning. Every write into those documents
and every operation received for them is refused; the rest of the store works
as usual. The check runs once on the host, so it covers the executor worker
pool too. Any other value fails the boot. Programmatically:
`startSwitchboard({ protocol: { unsupportedStoredDocuments: "read-only" } })`.

### Reactor Feature Flags

| Variable                       | Description                                                        | Default |
| ------------------------------ | ------------------------------------------------------------------ | ------- |
| `REACTOR_DOCUMENT_DECISIONS`   | Decide writes from the document stream, not the meta cache         | `false` |
| `REACTOR_AUTH_ENFORCEMENT`     | Enforce the auth scope's policy at admission, replay and read      | `false` |
| `REACTOR_AUTH_GROUPS`          | Let `{ group }` principals match against group-document rosters    | `false` |
| `REACTOR_AUTH_CONDITIONS`      | Evaluate `where` / `match` conditions on grants                    | `false` |
| `REACTOR_UNDO_V3`              | Support base-reducer 3 (id-targeted undo)                          | `true`  |

Set an enforcement flag to the literal `true` to enable it. Each requires the one
above it, and switchboard refuses to start on a set that skips one — a partially
enforcing reactor would apply less than the operator asked for.
`REACTOR_UNDO_V3` has no prerequisites and is on unless set to the literal
`false` (an empty value counts as on). New documents then take base-reducer 3,
and a peer without it is held from those documents until it upgrades.
Programmatically: `protocol.featureFlags.undoV3`.

The enforcement flags change replay outcomes, which are consensus outcomes, so
**a flag flips for a whole document-sharing fleet, never per node**. Two nodes that share
documents and disagree on the flags diverge, exactly as two nodes on
incompatible versions would. Connect carries the same flags in
`connect.reactor.featureFlags` (see
`apps/academy/docs-next/08-connect/10-reactor-and-sign-in-settings.md`); a fleet
that includes browser replicas has to set them there too.

Sweep the store before enabling either auth flag — neither unsafe condition is
repairable after the fact, because the auth stream is never reshuffled:

```bash
cd packages/reactor && pnpm preflight:auth --pg <connection-string>
```

Exit `0` is clean for both; `1` means streams unsafe for `authEnforcement`, `2`
means documents unsafe for `authConditions`, `3` both, and `68` means the run
died having checked nothing. Gate on the whole code, not on a bit.

One expectation worth stating: turning enforcement on protects nothing that
already exists. The host's permission tables still own sync serving and the
GraphQL boundary, and every document that predates the auth scope carries an
uninitialized policy, which allows everything. Enforcement bites only on
documents that have emitted `INITIALIZE_AUTH`.

### Remote Drives

`remoteDrives` lists drive URLs (`<reactor>/d/<id or slug>`) this switchboard syncs with other reactors, both ways. It pulls a drive only the other reactor holds, and pushes one only it holds (the URL then names the drive's id). It keeps one remote per drive (`remote-drive-<id>`) across restarts. It binds them in the background and tries again until a remote answers, so the start never waits on one.

`syncIdentity: { keypairPath, storagePath }` names the `ph login` these requests authenticate as; without it they go anonymously. Operators bind a drive at runtime with the `syncDriveWithRemote(url)` mutation and unbind it with `unsyncDriveFromRemote(driveId)`.

### Authentication Configuration

```typescript
const options = {
  auth: {
    enabled: true,
    guests: ["0x123", "0x456"],
    users: ["0x789", "0xabc"],
    admins: ["0xdef", "0xghi"],
  },
};
```

### Storage Options

Switchboard supports multiple storage backends:

- **Filesystem**: Local file-based storage (default)
- **PostgreSQL**: Persistent database storage
- **Redis**: Caching layer (optional)

### Keyframes

A keyframe is a stored copy of a whole document that saves a cold read from replaying its full history. Set how often one is written and how many a document stream keeps, per document type, in `powerhouse.config.json`:

```json
{
  "reactor": {
    "keyframes": {
      "default": { "interval": 10, "keep": 4 },
      "types": {
        "acme/email": { "interval": 50, "keep": 1 },
        "acme/invoice": { "keep": 12 }
      }
    }
  }
}
```

A rule takes what it leaves out from `default`. `"keep": null` keeps every keyframe. Without this block a keyframe is written every 10 revisions and all of them stay. `PH_KEYFRAMES` holds the same JSON and replaces the block whole.

New keyframes then stay within `keep` on their own. To apply a `keep` to keyframes already stored, and to remove all keyframes of deleted documents, use the reactor monitor's Keyframes tab or the CLI. Both need `INSPECTION_ADMIN_ENABLED=true` and a caller in the host's `ADMINS`:

```bash
ph keyframes preview --url http://localhost:4001/graphql   # reads only
ph keyframes clean --yes --url http://localhost:4001/graphql
ph keyframes reclaim --yes --url http://localhost:4001/graphql
```

A clean-up deletes in small paced statements beside live traffic and can be run again at any time. It frees space inside the table, which new rows reuse; the disk only shrinks after `reclaim`, which rewrites the `Keyframe` table:

- **PGlite:** runs in the store's maintenance lane at the first second without a statement, and reports the store as busy after 15 minutes. The store answers nothing during the rewrite. It needs free disk of about twice the table's live size.
- **Postgres:** `reclaim` only says what to do. Run `VACUUM FULL reactor."Keyframe"` in a quiet moment; it takes an `ACCESS EXCLUSIVE` lock, so writes that add a keyframe wait for it. `pg_repack` does the same without holding the lock.

### Observability

Switchboard bootstraps Sentry and OpenTelemetry from a single module (`src/observability.mts`) that is imported as the very first thing in `src/index.mts`. The OpenTelemetry instrumentations (`http`, `express`, `pg`, `graphql`) register require-time hooks at load, so the import order must not be changed.

What runs depends on which environment variables are set:

- `SENTRY_DSN` set → Sentry error reporting is initialized.
- `ENABLE_TRACING=true` or `NODE_ENV=production`, **and** at least one trace destination is configured (`TEMPO_ENDPOINT` or `SENTRY_DSN`) → OpenTelemetry tracing is initialized. Spans go to Tempo over OTLP HTTP if `TEMPO_ENDPOINT` is set, and/or to Sentry via `SentrySpanProcessor` if `SENTRY_DSN` is set. When both are set, the same trace IDs appear in Tempo and Sentry and cross-link in Grafana.
- Tracing requested (prod or `ENABLE_TRACING=true`) but no destination configured → a warning is logged and tracing is **not** started. This avoids the cost of patching `http`/`express`/`pg`/`graphql` and generating spans only to drop them. Set `TEMPO_ENDPOINT` and/or `SENTRY_DSN` to enable.
- `OTEL_EXPORTER_OTLP_ENDPOINT` set → metrics export to that OTLP HTTP endpoint via a periodic reader. Reactor metrics emitted by `@powerhousedao/opentelemetry-instrumentation-reactor` flow through the same global meter provider.
- `SENTRY_TRACING_ENABLED=false` → spans are kept out of Sentry while errors still go there and traces still go to Tempo. It does not switch tracing on or off; `ENABLE_TRACING` does.

If neither Sentry nor a tracing destination is configured, the module is a no-op and no exporters or instrumentations are registered.

#### Environment Variables

| Variable                      | Description                                                                                                                                                                  | Default                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `SENTRY_DSN`                  | Sentry DSN. When unset, Sentry is disabled.                                                                                                                                  | -                                                   |
| `SENTRY_ENV`                  | `environment` tag passed to `Sentry.init`.                                                                                                                                   | -                                                   |
| `SENTRY_RELEASE`              | Release tag (must match the version uploaded by CI for source maps to resolve).                                                                                              | `v${npm_package_version}` if available              |
| `SENTRY_TRACES_SAMPLE_RATE`   | APM sampling rate (0.0–1.0).                                                                                                                                                 | `0.1`                                               |
| `ENABLE_TRACING`              | The tracing switch: `true` requests tracing outside production. Tracing only starts when a destination is also set.                                                          | `false` (also requested when `NODE_ENV=production`) |
| `NODE_ENV`                    | When `production`, tracing is requested automatically. Also exported as `deployment.environment` attribute.                                                                  | `development`                                       |
| `OTEL_SERVICE_NAME`           | `service.name` resource attribute.                                                                                                                                           | `switchboard`                                       |
| `TENANT_ID`                   | `tenant.id` resource attribute (used to slice traces by tenant in Grafana).                                                                                                  | `default`                                           |
| `TEMPO_ENDPOINT`              | OTLP HTTP endpoint for trace export. When unset, OTLP trace export is disabled. In-cluster deploys typically set `http://tempo.monitoring.svc.cluster.local:4318/v1/traces`. | -                                                   |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | OTLP HTTP endpoint for metrics export. Metrics export is disabled when unset.                                                                                                | -                                                   |
| `OTEL_METRIC_EXPORT_INTERVAL` | Metric export interval in milliseconds.                                                                                                                                      | `60000`                                             |

#### Local Development

Tracing is off by default outside production, so a bare `pnpm dev` does not need any of these set. To exercise the full pipeline locally, point `TEMPO_ENDPOINT` and `OTEL_EXPORTER_OTLP_ENDPOINT` at a local OTel collector (or Tempo + Prometheus) and run with `ENABLE_TRACING=true`:

```bash
ENABLE_TRACING=true \
TEMPO_ENDPOINT=http://localhost:4318/v1/traces \
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/metrics \
SENTRY_DSN=... \
pnpm dev
```

## 🐳 Docker Deployment

### Using Docker Compose

```yaml
version: "3.8"
services:
  switchboard:
    image: powerhouse/switchboard:latest
    ports:
      - "4001:4001"
    environment:
      - PORT=4001
      - DATABASE_URL=postgresql://user:pass@db:5432/switchboard
      - REDIS_URL=redis://redis:6379
    depends_on:
      - db
      - redis

  db:
    image: postgres:15
    environment:
      POSTGRES_DB: switchboard
      POSTGRES_USER: user
      POSTGRES_PASSWORD: pass

  redis:
    image: redis:7-alpine
```

### Environment Variables for Docker

```bash
# Database
PH_SWITCHBOARD_DATABASE_URL="postgresql://user:pass@db:5432/switchboard"
PH_SWITCHBOARD_REDIS_URL="redis://redis:6379"

# Packages
PH_PACKAGES="package1,package2,package3"
```

## 🔧 Development

### Project Structure

```
src/
├── index.ts          # Main entry point
├── server.ts         # Server implementation
├── config.ts         # Configuration management
├── types.ts          # TypeScript type definitions
├── utils.ts          # Utility functions
├── profiler.ts       # Profiling integration
├── install-packages.ts # Package installation
└── clients/          # External client integrations
    └── redis.ts      # Redis client
```

### Available Scripts

```bash
# Build the project
pnpm build

# Start in development mode
pnpm dev

# Start production server
pnpm start

# Run database migrations (PostgreSQL only)
pnpm migrate

# Check migration status
pnpm migrate:status

# Lint code
pnpm lint

# Clean build artifacts
pnpm clean
```

### Database Migrations

Switchboard uses Kysely for database migrations when running with PostgreSQL. Migrations are handled differently depending on your storage backend:

- **PGlite (default)**: Migrations run automatically on startup
- **PostgreSQL**: Migrations can be run manually or as part of your deployment pipeline

#### Running Migrations

```bash
# Via pnpm scripts (from apps/switchboard directory)
DATABASE_URL="postgresql://user:pass@localhost:5432/db" pnpm migrate

# Check which migrations have been applied
DATABASE_URL="postgresql://user:pass@localhost:5432/db" pnpm migrate:status

# Via ph CLI (from anywhere)
ph switchboard --db-path postgresql://user:pass@localhost:5432/db --migrate
ph switchboard --db-path postgresql://user:pass@localhost:5432/db --migrate-status
```

#### Environment Variables for Migrations

The migration commands check for a PostgreSQL URL in this order:

1. `PH_SWITCHBOARD_DATABASE_URL`
2. `PH_REACTOR_DATABASE_URL`
3. `DATABASE_URL`

If no PostgreSQL URL is found, migrations are skipped with a message (PGlite handles migrations automatically). `powerhouse.config.json` -> `switchboard.database.url` was removed in 6.4: when it is set and none of the variables is, `pnpm migrate` stops with an error instead of skipping.

#### CI/CD Integration

For production deployments, run migrations before starting the server:

```bash
# Run migrations then start
ph switchboard --migrate && ph switchboard

# Or with pnpm
pnpm migrate && pnpm start
```

### Adding New Features

1. **Document Models**: Add new document model modules to the reactor builder
2. **Storage Backends**: Implement new storage adapters
3. **Authentication**: Extend authentication logic
4. **API Endpoints**: Add new GraphQL resolvers

## 📚 API Reference

### GraphQL Endpoints

Switchboard exposes a GraphQL API for document operations:

- **Document Models**: Query and mutate document models
- **Document Drives**: Manage document drives
- **Reactor Operations**: Execute reactor operations

### REST Endpoints

- `GET /health` - Health check endpoint
- `POST /graphql` - GraphQL endpoint
- `GET /graphql` - GraphQL playground (development)

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the ISC License - see the [LICENSE](LICENSE) file for details.

## 🆘 Support

- **Documentation**: [Powerhouse Docs](https://docs.powerhouse.com)
- **Issues**: [GitHub Issues](https://github.com/powerhouse-inc/powerhouse/issues)
- **Discussions**: [GitHub Discussions](https://github.com/powerhouse-inc/powerhouse/discussions)

## 🔗 Related Projects

- [@powerhousedao/reactor-api](https://github.com/powerhouse-inc/powerhouse/tree/main/packages/reactor-api) - Reactor API package
- [@powerhousedao/document-drive](https://github.com/powerhouse-inc/powerhouse/tree/main/packages/document-drive) - Document drive management
- [@powerhousedao/document-model](https://github.com/powerhouse-inc/powerhouse/tree/main/packages/document-model) - Document model system
