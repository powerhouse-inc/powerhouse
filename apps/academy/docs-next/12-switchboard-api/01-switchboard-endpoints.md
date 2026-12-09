---
title: Switchboard endpoints
description: The HTTP paths a Switchboard serves, from `/graphql` and its subgraphs to `/mcp`, `/explorer`, `/health` and `/ready`, and which need an authenticated caller when auth is on. Read it to find the URL a client calls.
---

# Switchboard endpoints

A Switchboard serves GraphQL, `reactor-mcp`, a drive lookup, and health checks on one port. In Vetra, `switchboardUrl` in `.ph/vetra-runtime.json` is the URL of `/graphql`, such as `http://localhost:7491/graphql`. See [Run the project](../01-get-started/04-run-the-project.md).

The paths below are those of a Switchboard without a base path. With `BASE_PATH`, the paths under `/graphql`, `/d/<drive>` and `/explorer` start with it. `/graphql/subscriptions`, `/mcp`, `/health` and `/ready` keep their paths. See [Run Switchboard on its own](../11-hosts/05-run-switchboard-on-its-own.md).

## Paths

| Path | Serves |
| --- | --- |
| `/graphql` | The supergraph: every subgraph below, merged into one schema. Send `POST` requests with a GraphQL body. |
| `/graphql/<subgraph>` | One subgraph alone, under its name. |
| `/graphql/r` | The reactor subgraph: documents, operations, relationships, drive nodes, and jobs. See [Read documents over GraphQL](02-read-documents-over-graphql.md) and [Write documents over GraphQL](06-write-documents-over-graphql.md). |
| `/graphql/<model-name>` | The subgraph of one document model, such as `/graphql/todo-list`. See [Document model subgraphs](03-document-model-subgraphs.md). |
| `/graphql/system` | The `system` query: the build of `@powerhousedao/reactor-api` that Switchboard runs. See [The system query](#the-system-query). |
| `/graphql/packages` | Installs and removes packages at runtime. Present when Switchboard has a package registry, which `ph init` sets in `packageRegistryUrl`. See [Install packages at runtime](05-install-packages-at-runtime.md). |
| `/graphql/analytics` | The analytics series that analytics processors write. See [How processors work](../07-processors/01-how-processors-work.md). |
| `/graphql/subscriptions` | Subscriptions over WebSocket, with the `graphql-ws` protocol, for every subgraph. See [Subscribe to changes](04-subscribe-to-changes.md). |
| `/graphql/stream`, `/graphql/<subgraph>/stream` | Subscriptions over server-sent events. See [Subscribe to changes](04-subscribe-to-changes.md). |
| `/d/<drive>` | A `GET` returns a drive's `id`, `slug`, `name`, `icon`, `meta` and `graphqlEndpoint`, by the drive's id or slug. Connect reads it to add a drive. |
| `/mcp` | `reactor-mcp` over streamable HTTP. A coding agent or another MCP client connects to it. The `mcp` plugin of `hosts/switchboard/host.js` mounts it. |
| `/explorer` | A GraphiQL page that sends its queries to `/graphql`. `?query=<query>` fills in the editor. |
| `/health` | `200` with `OK` while Switchboard runs. |
| `/ready` | `200` with `OK` once Switchboard has registered its subgraphs and created the drives its host declares, `503` with `starting` before. |

The project's own subgraphs are under `/graphql/<subgraph>` too. See [Create a subgraph](../06-subgraphs/01-create-a-subgraph.md).

## The system query

```graphql
query Version {
  system {
    version
    gitHash
    gitUrl
  }
}
```

`version` is the version of Switchboard's `@powerhousedao/reactor-api`. `gitHash` is `unknown` when the build doesn't record it, and `gitUrl` is then `null`. Every caller may read it.

## Who may call each path

By default, Switchboard reads no tokens and lets every caller do everything. With auth on, Switchboard's authorization policy checks each caller. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

| Path | With auth on |
| --- | --- |
| `/health`, `/ready`, `/explorer` | Open to every caller. The queries that `/explorer` sends are checked like any other. |
| `/graphql` and its subgraphs, `/stream` paths, `/mcp` | A caller without a token gets through, but each read and write passes only when the policy lets that caller do it. A refused check returns a `FORBIDDEN` or `UNAUTHENTICATED` error. |
| `/graphql/analytics` | Admins only. |
| `installPackage` and `uninstallPackage` in `/graphql/packages` | Admins only. |
| `/graphql/subscriptions` | Each event reaches the subscriber only when the policy lets it read the document. |
| `/d/<drive>` | Returns `404` with `Drive not found` when the caller may not read the drive. |

Switchboard has a stricter setting that refuses every caller without a token, on the GraphQL paths, the WebSocket and `/mcp`. See [Switchboard environment variables](../11-hosts/13-switchboard-environment-variables.md).
