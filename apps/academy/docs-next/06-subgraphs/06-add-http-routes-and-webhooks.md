---
title: Add HTTP routes and webhooks
description: Serve HTTP routes from a subgraph with `this.http` or from a processor with `module.http`, choose who may call them, and receive signed webhook deliveries from another service. Read it when a project needs a REST endpoint or a webhook URL in Switchboard.
---

# Add HTTP routes and webhooks

Switchboard gives each package an HTTP scope for routes of its own, next to GraphQL. A subgraph reaches it as `this.http`, and a processor's factory as `module.http`. Connect has no HTTP server, so `module.http` is `undefined` there.

## Find the route's URL

Switchboard serves a route at `<Switchboard URL>/api/<package name>/<path>`. The package name is the `name` in the project's `package.json`, as written. A scoped name takes two segments: `@acme/todo` serves `todo-lists` at `/api/@acme/todo/todo-lists`. With `BASE_PATH` set, the URL starts with it.

`http.baseUrl` is the URL that every route of the scope starts with. The handle that a registration returns has the route's `url`. When the name in `package.json` isn't a valid npm package name, Switchboard logs `Package "<name>" cannot host HTTP routes`, and each registration throws.

## Add a route to a subgraph

Register routes in `onSetup` and dispose their handles in `onDisconnect`. When Vetra reloads a package, Switchboard calls the old instance's `onDisconnect` before the new instance's `onSetup`.

For classes that extend `Subgraph`, Switchboard also tracks routes registered during setup. A successful reload releases any of those routes the old instance left behind. If the replacement fails during setup, the previous routes stay available. Two active subgraphs or processors in the same package can't claim the same method and path.

An old route can receive a request after `onDisconnect` runs. Switchboard waits for the other subgraphs in the package to finish setup before restoring a failed replacement. If a handler depends on a resource you close, mark it unavailable before closing it. Return `503` while it is unavailable. Make `onSetup` safe to run again on the same instance and mark the resource ready only after it opens.

```ts
// subgraphs/todo-search/index.ts, in the TodoSearchSubgraph class
private routes: ScopedRouteHandle[] = [];

override async onSetup(): Promise<void> {
  this.routes.push(
    this.http.get("todo-lists/:id/count", async (_request, ctx) => {
      const document = await this.readClient.get(ctx.params.id);
      if (!TodoList.utils.isDocumentOfType(document)) {
        return Response.json({ error: "Not a todo list" }, { status: 404 });
      }
      return Response.json({ count: document.state.global.items.length });
    }),
  );
}

override async onDisconnect(): Promise<void> {
  for (const route of this.routes.splice(0)) route.dispose();
}
```

Import the type `ScopedRouteHandle` from `@powerhousedao/reactor-api`, and `TodoList` from `../../document-models/todo-list/index.js`. A route runs outside a GraphQL request, so it has no `request.clients` and no `assertCan*` checks. `this.readClient` reads any document, so decide in the handler who may see what it returns. A handler that throws sends `500 Internal server error`, and Switchboard logs the error.

## Add a route to a processor

The host builds one processor per drive, and all of them share the package's scope. Put the drive's id in the path, so each processor registers its own route, and dispose it in `onDisconnect`. This example serves the rows of the `TodoIndex` relational processor:

```ts
// processors/todo-index/processor.ts, in the TodoIndex class
private route: ScopedRouteHandle | undefined;

serve(http: IHttpScope, driveId: string): void {
  this.route = http.get(`drives/${driveId}/documents`, async () => {
    const rows = await this.relationalDb
      .selectFrom("documents")
      .selectAll()
      .execute();
    return Response.json(rows);
  });
}

onDisconnect(): Promise<void> {
  this.route?.dispose();
  return Promise.resolve();
}
```

```ts
// processors/todo-index/factory.ts, before the return
if (module.http) processor.serve(module.http, driveHeader.id);
```

Import the types `IHttpScope` and `ScopedRouteHandle` from `@powerhousedao/shared/processors`.

## Choose who may call a route

Pass options before the handler: `http.get(path, { auth: "public" }, handler)`. `auth` takes one of these values:

| `auth` | Who reaches the handler |
| --- | --- |
| `"renown"` (the default) | With `AUTH_ENABLED=true`, a caller with a valid bearer token. Others get `401`. Without `AUTH_ENABLED`, every caller. |
| `"renown-optional"` | Every caller. When Switchboard reads tokens, a valid token sets `ctx.user`, and an invalid one gets `401`. |
| `"public"` | Every caller. No token is read, and `ctx.user` is `undefined`. |
| A function | The callers it accepts. It receives the Node `IncomingMessage` and returns `{ authorized: true }`, `{ authorized: false, status, message }`, or `{ authorized: false, response }`. `ctx.user` is `undefined`. |

`ctx.authEnabled` is `true` when Switchboard checked the caller's identity. A route that needs a known caller checks `ctx.user` itself. See [Check the caller in a subgraph](04-authorization.md) for the auth settings.

## Read the request

A handler receives a Fetch `Request` and a context, and returns a `Response`. The context has:

- `params`: the path's parameters, such as `id` for `todo-lists/:id`. A wildcard, `files/*rest`, joins the segments with `/`.
- `user` and `authEnabled`: the caller, as the preceding section describes.
- `rawBody`: the bytes received, with `body: "raw"` only.
- `signal`: aborts when the client disconnects.
- `transport`: `proto`, `host`, `prefix` and `baseUrl` of the request, as the client sent it.

The `body` option sets how the handler gets the body. `"parsed"`, the default, buffers it for `request.json()` or `request.text()`. `"raw"` also sets `ctx.rawBody`. `"stream"` passes the live stream. `"none"` doesn't read it. A buffered body larger than `maxBodyBytes`, 1 MiB by default, gets `413`.

- `prefix: true` also serves every path below the route's path.
- `http.route({ method, path, handler, ...options })` takes the same options, and an array of methods.
- `http.nodeRoute(spec)` passes the Node `IncomingMessage` and `ServerResponse`, for a protocol that writes the response itself. It takes `auth` and `prefix`, not `body` or `maxBodyBytes`.

## Receive webhooks

A webhook URL is `<Switchboard URL>/webhooks/<token>`. The token is random, so the URL names neither the package nor the document. The origin is `PUBLIC_URL`, or `http://localhost:<port>` without it.

Register a family of endpoints once, then make one endpoint per key, such as a document id. To change documents when a delivery arrives, register in a processor's factory and write with `module.dispatch`. A subgraph's handler runs outside a GraphQL request, so it has no write client.

```ts
// processors/todo-index/factory.ts, before the return
const endpoints = await module.http?.webhooks.register({
  name: "todo-items",
  defaults: {
    methods: ["POST"],
    verify: {
      scheme: "hmac-prefixed",
      secret: process.env.TODO_WEBHOOK_SECRET,
    },
    dedupe: { field: "id" },
  },
  onRequest: async (request) => {
    const event = request.body as { id: string; label: string };
    await module.dispatch.execute(request.key, "main", [
      TodoList.actions.addItem({ id: event.id, label: event.label }),
    ]);
    return { status: 202 };
  },
});
```

The factory imports `TodoList` from `../../document-models/todo-list/index.js`.

- `endpoints.endpointFor(key)` returns `{ url, token, createdAt }`, the same token each time for one key. Give `url` to the sender. `onRequest` receives the key as `request.key`.
- `endpoints.revoke(key)` deletes an endpoint, and `endpoints.list()` lists them.
- `register` replaces a family of the same `name` in the package, so a factory that runs once per drive can call it each time. A subgraph and a processor of one package share the scope, so register each family in one place.
- `request` also has `method`, `path`, `queryParams`, `headers` (lowercase names, with credentials and the signature header masked), `raw` and `body`. JSON and form bodies arrive decoded.
- The reply has `status`, and optional `body`, `contentType` and `headers`. `unprocessed: true` tells Switchboard to accept the sender's retry of this delivery.

## Verify and filter deliveries

Settings in `defaults` apply to every endpoint of the family. To set them per endpoint, pass `policyFor(key)`, which returns settings merged over `defaults`, or `undefined` to switch the endpoint off.

| Setting | Effect |
| --- | --- |
| `verify` | Checks the signature. `scheme` is `"token"` (header `x-webhook-token`), `"hmac"` (`x-signature`), `"hmac-prefixed"` (`x-hub-signature-256`, `sha256=<digest>`), `"hmac-timestamped"` (`stripe-signature`, `t=<unix>,v1=<digest>`) or `"none"`. `header`, `algorithm` (`sha256` by default), `encoding` (`hex` by default), `prefix` and `toleranceSeconds` (300 by default) adjust it. |
| `methods` | The accepted methods. Others get `405`. |
| `dedupe` | `field` names the sender's delivery id. A repeat within `ttlSeconds`, 300 by default, gets `200` and doesn't reach `onRequest`. |
| `challengeField` | A field the sender expects back. A delivery that has it gets its value, and doesn't reach `onRequest`. |
| `maxBodyBytes` | The largest body, 1 MiB by default. Larger bodies get `413`. |

A field is a query parameter or a top-level body field (`"id"`), a header (`{ header: "x-delivery-id" }`), or a dotted path into the body (`{ body: "data.object.id" }`).

An unknown token and an endpoint switched off both get `404`. A failed signature gets `401`. While the package isn't loaded, its endpoints answer `503`, and they keep their tokens.
