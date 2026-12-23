# HTTP & Gateway Abstraction

`reactor-api` separates GraphQL and HTTP concerns into two independent interfaces,
`IGatewayAdapter` and `IHttpAdapter`, with authentication threaded between them
using the Fetch API `Request` object as a shared key. This makes it possible to
swap the underlying HTTP framework (currently Express) or the supergraph gateway
(by default the in-process stitching gateway, which serves through Apollo Server)
without touching application logic.

---

## Interfaces

### `IHttpAdapter`: HTTP transport

Owns everything related to the underlying HTTP server: binding ports, registering
routes, and bridging framework-native request/response objects into the Fetch API
types that the rest of the system speaks.

```
src/graphql/gateway/types.ts
```

| Method                           | Purpose                                                                                                                                                                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setupMiddleware(config)`        | Install CORS and body-parser. Called once during init.                                                                                                                                                                        |
| `mount(path, handler, opts?)`    | Register a `FetchHandler` at a path. `exact: false` (default) is an exact-path match stored in an internal dispatch map; `exact: true` is a prefix match (router `.use()` semantics).                                         |
| `getRoute(path, handler)`        | Register a read-only GET route directly on the underlying app (used for `/health`, `/explorer`).                                                                                                                              |
| `mountRawMiddleware(middleware)` | Mount a raw Connect/Express-compatible middleware function (e.g. the Vite dev server). The cast to the framework's native type is contained inside the adapter implementation; call sites need no framework-specific imports. |
| `listen(port, tls?)`             | Start the HTTP server. Returns the `http.Server` so callers can attach WebSocket servers. Supports three TLS modes: `true` (devcert), `{ keyPath, certPath }` (files), `{ cert, key }` (in-memory buffers).                   |
| `handle`                         | Read-only escape hatch returning the raw framework object (e.g. the Express `app`). Use only for integrations that have no framework-agnostic equivalent yet (e.g. Express-specific SSE handlers with a path argument).       |

### `IGatewayAdapter<TContext>`: GraphQL execution

Handles GraphQL-specific concerns: compiling schemas into request handlers,
composing the supergraph, and attaching WebSocket subscription support.

```
src/graphql/gateway/types.ts
```

| Method                                                              | Purpose                                                                                                                                                                 |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start(httpServer)`                                                 | One-time startup (e.g. drain-on-close plugin).                                                                                                                          |
| `createHandler(schema, contextFactory)`                             | Returns a `FetchHandler` for a single subgraph schema.                                                                                                                  |
| `createSupergraphHandler(getSubgraphs, httpServer, contextFactory)` | Composes all subgraphs and returns a single `FetchHandler` for the supergraph. `getSubgraphs` is called eagerly and again on every `updateSupergraph()`.                |
| `updateSupergraph()`                                                | Re-composes the supergraph from the current subgraph list and swaps it into the running gateway. No-op before `createSupergraphHandler` is called.                      |
| `stop()`                                                            | Graceful shutdown.                                                                                                                                                      |

### `FetchHandler`: the boundary

```typescript
type FetchHandler = (request: Request) => Promise<Response>;
```

This is the shared contract between the two interfaces. `IGatewayAdapter` produces
`FetchHandler` values; `IHttpAdapter` consumes them via `mount()`. Both use the
standard Fetch API `Request` and `Response` types. No Express types cross this
boundary.

---

## Auth threading

Authentication context flows from the HTTP edge to GraphQL resolvers via a
`WeakMap` keyed on the Fetch API `Request` object. Because the same `Request`
instance travels from `IHttpAdapter.mount()` through to `IGatewayAdapter.createHandler()`,
the WeakMap lookup is always guaranteed to find the context set during
authentication, without mutating shared state or passing extra arguments.

```
src/graphql/gateway/auth-middleware.ts
src/services/auth.service.ts
```

### Types

```typescript
// The context stored per-request
interface AuthContext {
  user?: User; // undefined when the request carries no token
  admins: string[];
  auth_enabled: boolean;
}

// Middleware wraps a FetchHandler, adding auth
type AuthFetchMiddleware = (handler: FetchHandler) => FetchHandler;
```

### How it works

```
Incoming HTTP request
  → IHttpAdapter  (bridges Express req → Fetch Request)
  → authFetchMiddleware(handler)(request)
      → AuthService.authenticateRequest(request)
          → invalid token  ──→  401 Response returned immediately
          → valid / no token ──→  AuthContext
      → authContextMap.set(request, authCtx)   // WeakMap entry
      → next(request)   // original FetchHandler
  → IGatewayAdapter FetchHandler (Apollo Server)
      → contextFactory(request)
          → getAuthContext(request)   // WeakMap lookup (same Request instance)
          → builds GraphQL Context { user, isAdmin, headers, db, ... }
  → Resolver receives Context
```

`getAuthContext` is intentionally not exported from the package index. It is an
internal coupling point between `auth-middleware.ts` and `graphql-manager.ts`.

`AuthService.authenticate()` (the old Express middleware signature) is kept for
backwards compatibility but is `@deprecated`. New code uses `authenticateRequest()`.

### WeakMap lifecycle

`WeakMap` entries are garbage-collected automatically when the `Request` object is
collected. There is no manual cleanup or risk of memory leaks for long-lived servers.

---

## Request lifecycle

```
Client HTTP request
  │
  ▼
ExpressHttpAdapter.#serveFetchHandler()
  ├── Converts Express req → Fetch Request (URL, headers, body)
  └── Calls FetchHandler (which is the auth-wrapped handler)
        │
        ▼
      createAuthFetchMiddleware(authService)(graphqlHandler)
        ├── AuthService.authenticateRequest(request)
        │     ├── auth disabled → AuthContext { auth_enabled: false }
        │     ├── OPTIONS/GET  → AuthContext (no user)
        │     ├── no token     → AuthContext (no user)
        │     ├── bad token    → 401 Response  ──────────→ client
        │     └── good token   → AuthContext { user, ... }
        ├── authContextMap.set(request, authCtx)
        └── graphqlHandler(request)
              │
              ▼
            StitchingGatewayAdapter FetchHandler
              ├── contextFactory(request)
              │     └── getAuthContext(request)  → AuthContext
              │         → Context { user, isAdmin, headers, db }
              └── Executes GraphQL → Fetch Response
        │
        ▼
ExpressHttpAdapter converts Fetch Response → Express res
```

---

## Current implementations

### `ExpressHttpAdapter`

```
src/graphql/gateway/adapter-http-express.ts
```

Owns an Express `app` internally (creates one if none is provided). GraphQL
`FetchHandler` values are registered in an internal `Map` and dispatched through a
single Express middleware registered after `bodyParser`, so `req.body` is already
parsed when the Fetch `Request` is constructed.

The `handle` getter returns the Express `app`, which is needed at a small number of
call sites for Express-specific integrations (Vite dev server, SSE handlers).

### `StitchingGatewayAdapter` (default)

```
src/graphql/gateway/adapter-gateway-stitching.ts
```

`createHandler()` starts an `ApolloServer` for a single subgraph schema and
exposes it as a `FetchHandler` (`createApolloFetchHandler` in
`apollo-fetch-handler.ts`). `createSupergraphHandler()` merges every subgraph's
type definitions and resolvers into one schema with graphql-tools
(`mergeTypeDefs`, `mergeResolvers`, `makeExecutableSchema`) and serves it from
its own `ApolloServer`; supergraph fields run in-process, not over loopback HTTP.
A field that two subgraphs declare with different types is resolved by a
conflict policy (`"last"` by default) and logged; a subgraph whose own SDL does
not build is excluded and logged. `updateSupergraph()` builds a new server and
swaps it in; requests already running finish on the old one.

### `MercuriusGatewayAdapter`

```
src/graphql/gateway/adapter-gateway-mercurius.ts
```

A federation gateway for the Fastify HTTP adapter (`GATEWAY_ADAPTER=mercurius`).
It calls each subgraph over HTTP at its `url` and ignores the in-process
resolvers.

---

## Factory functions

```
src/graphql/gateway/factory.ts
```

```typescript
// Create a gateway adapter
const gatewayAdapter = await createGatewayAdapter("stitching", logger);
// → StitchingGatewayAdapter

// Create an HTTP adapter (optionally wrapping an existing Express app)
const { adapter: httpAdapter } = createHttpAdapter("express", existingApp);
// → ExpressHttpAdapter
```

The factory is the only place that names a concrete implementation. Everything
upstream (`GraphQLManager`, `server.ts`, subgraphs) works against the interfaces.

---

## Adding a new HTTP adapter (e.g. Fastify)

1. Implement `IHttpAdapter` in a new file `adapter-http-fastify.ts`:
   - `setupMiddleware`: install `@fastify/cors` and body parsing
   - `mount`: register a Fastify route that converts `FastifyRequest` to a Fetch `Request`, calls the handler, and writes the Fetch `Response` back to `FastifyReply`
   - `getRoute`: register a GET route on the Fastify instance
   - `mountRawMiddleware`: use `@fastify/middie` to mount the Connect-compatible middleware function
   - `listen`: call `fastify.listen({ port })` and return the underlying `http.Server` via `fastify.server`
   - `handle`: return the Fastify instance

2. Add `"fastify"` to `HttpAdapterType` in `factory.ts` and add a `case "fastify":` to `createHttpAdapter()`.

3. No other files change. `GraphQLManager`, `AuthService`, and all resolvers are
   unaware of which HTTP framework is in use.

---

## Adding a new gateway adapter (e.g. Yoga)

1. Implement `IGatewayAdapter<Context>` in a new file `adapter-gateway-yoga.ts`.
   The key method is `createHandler()`: construct a Yoga server and return a
   handler of type `(request: Request) => Promise<Response>`. Yoga's
   `handleRequest` already matches this signature.

2. Add `"yoga"` to `GatewayAdapterType` in `factory.ts` and add a case to
   `createGatewayAdapter()`.

3. Everything else (auth middleware, context factory, `IHttpAdapter.mount()`) is
   unchanged.
