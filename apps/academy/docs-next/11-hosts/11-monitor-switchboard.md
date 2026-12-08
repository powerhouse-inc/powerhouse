---
title: Monitor Switchboard
description: Send Switchboard's metrics over OpenTelemetry, its traces to Tempo or Sentry, its errors to Sentry and its profiles to Pyroscope, and probe it with `/health` and `/ready`. Read it to watch a deployed Switchboard.
---

# Monitor Switchboard

Switchboard reads its monitoring settings from environment variables when it starts. With none of `OTEL_EXPORTER_OTLP_ENDPOINT`, `TEMPO_ENDPOINT` and `SENTRY_DSN` set, `ph run switchboard` doesn't load the OpenTelemetry and Sentry code.

Under `ph run`, set the OpenTelemetry, tracing and Sentry variables in the shell or the deployment's environment, not in `.env`. `ph run` decides on them before Switchboard reads `.env`.

## Probe Switchboard

| Route | Answers |
| --- | --- |
| `GET /health` | `200` with `OK` once Switchboard listens. |
| `GET /ready` | `503` with `starting` while Switchboard starts, then `200` with `OK`. Under `ph run switchboard`, it waits until the declared drives exist. |

Both routes sit outside authentication, and traces leave them out.

## Export metrics

Set the endpoint of an OpenTelemetry collector:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | The collector. Switchboard sends metrics over OTLP/HTTP to `<endpoint>/v1/metrics`. |
| `OTEL_METRIC_EXPORT_INTERVAL` | `5000` | Milliseconds between exports. |
| `OTEL_SERVICE_NAME` | `switchboard` | The `service.name` of the metrics and traces. |

Switchboard starts `ReactorInstrumentation` from `@powerhousedao/opentelemetry-instrumentation-reactor` on its reactor, so the export holds the reactor's metrics:

| Prefix | Covers |
| --- | --- |
| `reactor.queue.*` | Jobs enqueued, dequeued, completed and failed, and the queue's depth. |
| `reactor.executor.*` | Job duration, active jobs, and the operations jobs produce. |
| `reactor.job.*` | The duration of a job from `PENDING` to `READ_READY` or `FAILED`. |
| `reactor.readmodel.*` | How long the read models take to index a job. |
| `reactor.eventbus.*` | Events emitted, by type. |
| `reactor.sync.*` | Remotes, and operations moved to dead letters. |
| `reactor.host.*` | The host's event loop delay and CPU use. |

A host that builds its own reactor exports the same metrics: create a `ReactorInstrumentation` with the reactor module, call `start()`, and configure a `MeterProvider` with an exporter in the host's entry point.

## Export traces

Switchboard traces HTTP, Express, GraphQL, Postgres and outgoing `fetch` calls when both of these hold:

- `ENABLE_TRACING=true`, or `NODE_ENV=production`.
- `TEMPO_ENDPOINT` or `SENTRY_DSN` is set.

With tracing requested and no destination, Switchboard logs a warning and traces nothing.

| Variable | Meaning |
| --- | --- |
| `TEMPO_ENDPOINT` | The full OTLP/HTTP traces URL, such as `http://tempo:4318/v1/traces`. |
| `TENANT_ID` | The `tenant.id` of every span. Default `default`. |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG` | The standard OpenTelemetry head sampler. It bounds the spans that reach Tempo and Sentry. |

The spans carry `deployment.environment`, which is `NODE_ENV`, or `development` without it.

## Report errors to Sentry

| Variable | Default | Meaning |
| --- | --- | --- |
| `SENTRY_DSN` | unset | Turns Sentry on. Switchboard sends every error, and a failed start. |
| `SENTRY_ENV` | unset | The Sentry environment. |
| `SENTRY_RELEASE` | `v<package version>` | The release the errors belong to. |
| `SENTRY_TRACING_ENABLED` | on | `false` sends errors only, with no transactions. Traces still go to Tempo. |
| `SENTRY_TRACES_SAMPLE_RATE` | `0.1` | The share of transactions sent while tracing is off. With tracing on, the OpenTelemetry sampler decides. |

## Profile with Pyroscope

| Variable | Default | Meaning |
| --- | --- | --- |
| `PYROSCOPE_SERVER_ADDRESS` | unset | Turns profiling on and names the Pyroscope server. |
| `PYROSCOPE_APPLICATION_NAME` | unset | The application name in Pyroscope. |
| `PYROSCOPE_USER`, `PYROSCOPE_PASSWORD` | unset | Basic authentication for the server. |
| `PYROSCOPE_WALL_ENABLED` | on | `false` turns wall-clock profiling off. CPU profiling always runs. |
| `PYROSCOPE_HEAP_ENABLED` | off | `true` turns heap profiling on. |

## Read the logs

`LOG_LEVEL` sets how much Switchboard logs: `verbose`, `debug`, `info`, `warn` or `error`. The default is `info`. An unknown value logs a warning and keeps `info`.
