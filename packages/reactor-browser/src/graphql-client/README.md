# GraphQL reactor client

A light client for `@powerhousedao/reactor-browser`'s React hooks. It fills the
document slots the full in-browser reactor fills, but satisfies them by talking
plain GraphQL to a Switchboard - so a webapp gets `useDocument`, `useDispatch`
and `useReactorClient` with no reactor, no PGLite and no job queue in its
bundle.

It fills the document slots and no others. `window.ph.vetraPackageManager` and
`window.ph.reactorClientModule` stay empty, so the package, document-model and
editor-module hooks find nothing - see [Limitations](#limitations). An app below
this provider renders the components it imports itself and builds its own
actions.

The client needs a Switchboard that serves document `meta` and
`protocolVersions`, the full `JobInfo` and `executeBatch`. Every document read
or write (`get`, `find`, `create`, `execute`, relationships, subscriptions)
selects the document fields, and `waitForJob` and `executeBatch` select the job
fields, so against an older Switchboard every call fails on the unknown fields.

## Mounting it

```tsx
"use client";

import { GraphQLReactorProvider } from "@powerhousedao/reactor-browser/graphql-client";

export default function DocumentsPage() {
  return (
    <GraphQLReactorProvider url="http://localhost:4001/graphql">
      <TodoDemo />
    </GraphQLReactorProvider>
  );
}
```

That is the whole integration. The provider builds a `GraphQLReactorClient`,
publishes it and a `DocumentCache` over it into `window.ph`, and everything below
uses the same document hooks Connect uses.

| Prop                | Default                   | What it does                                                                              |
| ------------------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| `url`               | required                  | The Switchboard's GraphQL endpoint.                                                       |
| `tokenProvider`     | the logged-in Renown user | Resolves the bearer token, per request. Return `undefined` to send a request anonymously. |
| `subscriptionsUrl`  | derived from `url`        | The websocket endpoint, `http` -> `ws` plus `/subscriptions`.                             |
| `realtime`          | `true`                    | Whether server-pushed changes reach subscribers.                                          |
| `attachmentService` | none                      | The attachment service, published into the slot the editors read.                         |
| `documentModels`    | none                      | The app's document model modules, published so the model hooks work (below).              |

The props are read once, when the client is built. Changing `url` afterwards
does not rebuild the client; remount the provider (or key it on the URL) if the
endpoint has to change at runtime.

### Document models

A light app has two equally supported modes. It can ship **no** modules and let
the Switchboard own the model entirely — actions are plain data, and the server
runs the reducer. Or it can pass the generated modules it imports itself, from
the package's `document-models` **subpath**:

```tsx
import { TodoV1, TodoV2 } from "my-models/document-models";

<GraphQLReactorProvider url={url} documentModels={[TodoV1, TodoV2]}>
```

Import from the `document-models` subpath, **never from the package root**. The
root entry also exports the package's `processorFactory`, and module resolution
happens before tree-shaking — a root import drags processor (server-side) code
into the browser bundle and can break the build outright, named imports or not.

`documentModels` publishes a fixed `StaticPackageManager` (one synthetic
package, built by `packageFromDocumentModels`) into the same
`window.ph.vetraPackageManager` slot Connect fills, which makes
`useDocumentModelModules` and `useDocumentModelModuleById` work below the
provider — typed action creators, `utils.createDocument()` for
`client.create`, and model metadata for the UI. The manager is static: it never
installs, updates or removes packages, and its mutating members throw.

**Versions resolve like the registry.** `useDocumentModelModuleById(type)`
returns the LATEST version of the type — the same choice the reactor makes when
a document is created — and `useDocumentModelModuleById(type, version)` pins an
exact one. Pass every version your package ships (as above) and the hooks pick
the right one.

**Modules only — not whole packages, and no editors.** Editors are not portable
outside Connect yet: they read the selected document through Connect's
drive/node selection (`useSelectedDocument`), which a light app deliberately
does not have, and bundling them inflates the app for components that cannot
run. Until editors take their document via props, a light app that wants an
editor-like UI imports the React components directly.

Server-side there is no client: the provider builds one only in the browser, so
the slots stay empty during SSR and the hooks report their normal loading
states.

## Reading and writing

Below the provider, the hooks behave exactly as they do in Connect. Create a
document with the client, then read it by id and dispatch actions to it:

```tsx
"use client";

import {
  useDispatch,
  useDocument,
  useReactorClient,
} from "@powerhousedao/reactor-browser/graphql-client";

function CreateButton({ onCreated }: { onCreated: (id: string) => void }) {
  const client = useReactorClient();

  return (
    <button
      disabled={!client}
      onClick={async () => {
        const created = await client!.create(createTodoDocument());
        onCreated(created.header.id);
      }}
    >
      Create todo list
    </button>
  );
}

function TodoList({ documentId }: { documentId: string }) {
  const document = useDocument(documentId);
  const [, dispatch] = useDispatch(document);
  const todos = readTodos(document);

  return (
    <>
      <button onClick={() => dispatch(addTodo("write the docs"))}>Add</button>
      <ul>
        {todos.map((todo) => (
          <li key={todo.id}>{todo.title}</li>
        ))}
      </ul>
    </>
  );
}
```

`useDocument` suspends, so wrap the reading component in a `<Suspense>`
boundary. `dispatch` takes an optional second argument that receives per-action
errors the server reported:

```tsx
dispatch(addTodo(title), (errors) =>
  setError(errors.map((error) => error.message).join("; ")),
);
```

The app needs no reducer and no document-model module. It builds actions and
documents, the Switchboard owns the model and rejects anything that does not
match it - a wrong `ADD_TODO` input comes back as a per-action error naming the
fields that failed, through the callback above.

## The client surface

`IReactorBrowserClient` - what the hooks depend on, and what both this client and
the full reactor client implement:

| Method                                            | Notes                                                                             |
| ------------------------------------------------- | --------------------------------------------------------------------------------- |
| `get(identifier, view?, signal?)`                 | By id or slug. A `view.revision` throws: the read API has no point-in-time reads. |
| `getOperations(identifier, view?, filter?, ...)`  | Paged; `next()` follows the cursor.                                               |
| `find(search, view?, paging?, signal?)`           | Paged documents by type, parent or ids; `useDocumentsOfType` reads by type.        |
| `create(document, parentIdentifier?, signal?)`    | Emits `Created`.                                                                  |
| `execute(identifier, branch, actions, signal?)`   | Fetches the document, stamps and signs a single action, pushes, emits `Updated`.  |
| `executeAsync(identifier, branch, actions, signal?)` | What `execute` writes, through `mutateDocumentAsync`: returns the job once the Switchboard holds it, and announces `Updated` once it is readable. A Switchboard backend writes through this, so no one request has to outlast a write. |
| `deleteDocument(identifier, propagate?, signal?)` | Emits `Deleted`.                                                                  |
| `subscribe(search, callback, view?)`              | Local emissions plus, lazily, the server's.                                       |
| `undo` / `redo(identifier, scope?, branch?, ...)` | Submits UNDO or REDO, signed by this client; on base-reducer 3 a RETRACT of the target `undoRedoTargets` resolves. |
| `undoRedoTargets(identifier, scope?, view?, ...)` | The base-reducer 3 targets, resolved by the Switchboard as the caller.            |
| `undoRedoAvailability(identifier, scope?, ...)`   | On base-reducer 3, read from `undoRedoTargets`.                                   |

The interface is declared as a `Pick` of the reactor's own `IReactorClient`, so
the signatures cannot drift.

The client also implements these `IReactorClient` members, outside the
interface:

| Method                                                  | Notes                                                                                                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `find(search, view?, paging?, signal?)`                 | By `type` and `parentId` at head. `ids`, `slugs` or a point-in-time view throw `GraphQLOperationNotSupportedError`; see `findIsServableOverGraphQL`. |
| `isServed(identifier, view?, signal?)`                  | Asks `documentServed`, the gate `find` passes. A point-in-time view, or a Switchboard without the query, throws `GraphQLOperationNotSupportedError`.  |
| `get{Outgoing,Incoming}Relationships`                   | Paged documents.                                                                                                                                     |
| `get{Outgoing,Incoming}RelationshipEdges`               | Paged edges.                                                                                                                                         |
| `executeBatch(request, signal?)`                        | Signs each job for its resolved id and emits the changes. A FAILED job throws `BatchJobFailedError` with every job's state.                          |
| `getJob(jobId, signal?)`                                | One `jobStatus` read, no polling; `undefined` when the server answers none.                                                                          |
| `waitForJob(jobOrId, signal?)`                          | Polls `jobStatus` until READ_READY or FAILED.                                                                                                        |
| `setPreferredEditor(identifier, editor, branch?)`       | A signed `SET_PREFERRED_EDITOR` through `execute`.                                                                                                   |
| `rename(identifier, name, branch?)`                     | A signed `SET_NAME` through `write.rename`, read back once readable.                                                                                |
| `addRelationship(source, target, type, metadata?, branch?)` | A signed `ADD_RELATIONSHIP` on the source through `write.addRelationship`; resolves with the source once readable. Not the Switchboard's `addRelationship` mutation, which signs with the Switchboard's key. |
| `removeRelationship(source, target, type, branch?)`     | A signed `REMOVE_RELATIONSHIP`, as `addRelationship`.                                                                                                |
| `write.rename`, `write.addRelationship`, `write.removeRelationship` | `write.execute` of the action above: a handle once the job is accepted. The source is read first for the id the action names and is signed for; the target is resolved by a `document`-scope read, and one the Switchboard answers `NOT_FOUND` for is taken as given. |
| `getCreateSignaturePolicy`                              | Read from `createDefaults`. A Switchboard without that query throws `GraphQLOperationNotSupportedError`. |
| `getCreateProtocolVersions`                             | What the Switchboard's `createDefaults` selects for the type and parent, as given: capped at what this build runs (a version of another known protocol it does not run, or a malformed answer, is refused) and fitted down to what this client's `documentModels` can predict. A Switchboard from before per-type selection answers reactor-wide; one without the query gives base-reducer 2, though `getCreateSignaturePolicy` refuses there. |
| `newDocument`                                           | Heads a model's new document with `getCreateProtocolVersions` and `getCreateSignaturePolicy`; the module comes from `documentModels`, or the built-in drive model. |
| `read.drives.getNode(driveId, nodeId, signal?)`         | Asks `driveNode`. Any drive type; the legacy `Node` shape. Absent or withheld throws.                                                                |
| `read.drives.listNodes(driveId, parentFolder?, ...)`    | Asks `driveNodes`, paged; `next()` follows the cursor. Omit `parentFolder` for every node, `null` for the root level.                                |

`resolveIdOrSlug`, `createEmpty`, `updateRelationship`, `moveRelationship`,
`write.drives` and the document-model module getters are not implemented here.

Plus what only this client has:

| Method                                    | Notes                                              |
| ----------------------------------------- | -------------------------------------------------- |
| `subgraph(name, getSdk)`                  | Binds a typed subgraph SDK. See below.             |
| `nodeSource()`                            | The node queries as an `IDriveNodeSource`.         |
| `request(document, variables?, options?)` | Runs a one-off document against the same endpoint. |
| `dispose()`                               | Closes the realtime socket. The provider calls it. |

`dispose()` is not terminal: a `subscribe` after it opens a new socket. React
remounts a tree by running an effect's cleanup and then the effect again on the
same client - `StrictMode` does it on every mount - and a terminal dispose would
leave those pages with no realtime and nothing logged.

`useReactorClient()` is typed as the shared subset. Reach the two extras with
`useSwitchboardClient()`, which returns the `GraphQLReactorClient` when that is
what is mounted and `undefined` otherwise.

### Writes are remote-first

No outbox, no optimistic reducer, no IndexedDB. A dispatch is a round trip and
the returned document is the server's. `execute` costs two requests: it reads
the document first, because that response is both the `sinceRevision` baseline
that narrows the returned operations and the state a signed action is stamped
against.

### Signing

The signer is resolved from `window.ph.renown` at push time, so a client built
before login signs after login with no rebuild.

- Logged-in Renown user, one action: the action is stamped with `prevOpHash`
  (`hashDocumentStateForScope(document, scope)`) and `prevOpIndex`
  (`header.revision[scope] - 1`, so `-1` on an empty scope), then signed.
- Logged-in user, more than one action in the batch: the batch is pushed
  unsigned and a warning is logged. The second action's baseline hash cannot be
  computed without running the reducer, which this client deliberately does not
  do.
- No user: nothing is stamped or signed. The server computes the hashes itself.

The Switchboard signs an unsigned action with its own key, so a non-empty
`signatures` list is not evidence of client-side signing. Check
`context.signer.user.address` if you need to know who signed.

With a signer, `create` builds the document's CREATE_DOCUMENT and
UPGRADE_DOCUMENT (and a parent's ADD_RELATIONSHIP) itself, signs them and
submits them through `executeBatch`. A create under a drive, and
`deleteDocument`, still run the Switchboard's own mutations, which build and
sign those actions on the server. The `signer` option may be a function that
resolves asynchronously.

### Reactivity

Every successful `create`, `execute` and `deleteDocument` emits a change event
to matching subscribers, which is what makes the `DocumentCache` invalidate
after a dispatch. `SearchFilter` is `{ type?, parentId?, ids?, slugs? }`, each
populated field an AND condition; `{}` matches everything, and `parentId` is
ignored because this client has no drive concept.

The first `subscribe` also opens one websocket to the Switchboard - one socket
for every subscriber - and subscribes to `documentChanges` with no `search`
argument. That is a firehose: the server sends every change the connection may
read, and this client applies each subscriber's own filter on the way out. A
change written by another user, another tab or a server-side processor reaches
the page with no reload.

Events live in id space. `search.ids` is matched against the resolved document
id, never against the identifier a write was issued with, so a `DocumentCache`
on this client must be read by id: a slug-keyed entry is never invalidated. The
one exception is `deleteDocument`, which announces the identifier it was called
with verbatim, because the mutation returns a boolean and there is no document
left to read an id off.

### Auth

One `tokenProvider`, resolved per request, applied to the generated SDK, the
hand-authored mutation, subgraph SDKs and the websocket's connection params
alike. The header is a lowercase `authorization`; on the socket it is the
`authorization` connection param, re-resolved on every reconnect.

```tsx
<GraphQLReactorProvider
  url={switchboardUrl}
  tokenProvider={async () => session?.accessToken}
>
```

Return `undefined` (or an empty string) and the request goes out with no
authorization header at all. A rejecting provider fails the request rather than
silently downgrading to anonymous.

The provider is called with the request's target, `{ url, aud }`: a bearer
names the host it is for (F3g), and a provider that mints one passes `aud` on
(`renown.getBearerToken({ aud: target.aud })`, `session.bearer({ aud })`). An
F3g host refuses a 6.4 bearer that names another host (`audience-mismatch`)
or none (`audience-missing`), and says so in `WWW-Authenticate` and the body's
`reason`. A pre-F3g host refuses any `aud` and names no reason: the client
sends the request once more with `aud: false`, and that host's later bearers
too (`bearerAudiences` in `@renown/sdk`), with a bearer that lives a minute at
most. A provider that hands out a token it did not mint (`session?.accessToken`)
can ignore the target. One that mints and ignores it gets every request
refused by a 6.4 host (`audience-missing`): the client warns once in the
console when a target named a host and the provider's bearer names none.

### Drive routing

A request that is known to belong to one drive carries that drive's id in a
`Drive-Id` header, which a Switchboard load balancer pins on: `create` of a
drive with no parent (its own id) and `execute` on a drive. The client cannot tell from an
identifier alone whether it names a drive, so for `create` under a parent,
`executeBatch`, `deleteDocument` and `find({ parentId })` it asks the
`driveIdFor` option, and sends nothing when that is absent or names no drive.
Where the client has its own proof and the option disagrees, the proof is sent
and the disagreement logged.

A Switchboard that does not own the drive answers 421, and the client throws
`GraphQLWrongBackendError` with the drive id and the server's payload.

## Typed subgraphs

A Switchboard serves a project's own subgraphs next to the reactor's supergraph,
at `<graphql base>/<name>`. `subgraph` derives that URL from the provider's
`url`, keeps one transport per name and hands the SDK the same auth middleware
every reactor call goes through - so an app configures one endpoint and one token
provider and reaches everything.

```tsx
"use client";

import { useSwitchboardClient } from "@powerhousedao/reactor-browser/graphql-client";
import { getRenownReadModelSdk } from "@/lib/renown-read-model-sdk";

function Probe() {
  const client = useSwitchboardClient();

  async function probe() {
    if (!client) return;
    const sdk = client.subgraph("renown-read-model", getRenownReadModelSdk);
    const { renownUsers } = await sdk.RenownUsers([address]);
    return renownUsers;
  }
}
```

Transport, auth and typing only: subgraph results are not cached, produce no
change events and never reach `useDocument`. Cache them with whatever the app
already uses for server state.

The registry caches the transport per name. It reuses the SDK only when the same
factory function is passed again, so two callers with two different generated
SDKs each get their own.

### Codegen recipe

Point `graphql-codegen` at the subgraph's endpoint and generate the same three
plugins this package generates its own SDK with (see `codegen.ts` at the root of
`@powerhousedao/reactor-browser`):

```ts
// codegen.ts
import type { CodegenConfig } from "@graphql-codegen/cli";

const config: CodegenConfig = {
  schema: "http://localhost:4001/graphql/renown-read-model",
  documents: ["src/**/*.graphql"],
  generates: {
    "./src/graphql/renown-read-model.ts": {
      plugins: [
        "typescript",
        "typescript-operations",
        "typescript-graphql-request",
      ],
      config: {
        scalars: {
          JSONObject: "NonNullable<unknown>",
          DateTime: "string | Date",
        },
        skipTypename: true,
        maybeValue: "T | null | undefined",
        gqlImport: "graphql-tag#gql",
      },
    },
  },
};

export default config;
```

The `typescript-graphql-request` plugin emits
`getSdk(client: GraphQLClient, withWrapper?: SdkFunctionWrapper)`, which is
exactly the `SubgraphSdkFactory` signature `subgraph` expects. Pass the generated
function straight in.

For an operation not worth generating an SDK for, use `request`:

```ts
const DOCUMENT_MODEL_IDS = `
  query DocumentModelIds {
    documentModels {
      items {
        id
      }
    }
  }
`;

type DocumentModelIds = {
  documentModels: { items: { id: string }[] };
};

const { documentModels } =
  await client.request<DocumentModelIds>(DOCUMENT_MODEL_IDS);
```

A document a code generator typed carries its own result type, so the type
argument is only needed for hand-written documents and strings.

## Attachments

Attachments are configured at the same point as everything else, but the app
constructs the service - which storage it talks to is the app's business, and
this package does not depend on the attachment implementation:

```tsx
<GraphQLReactorProvider url={url} attachmentService={attachmentService}>
```

The provider publishes it into the `window.ph.attachmentService` slot Connect
publishes it into, so `useAttachmentService` and the editors below find it.
Leave the prop out and the slot stays empty. The service is published from its
own effect, so an app that builds it asynchronously can pass it later without
rebuilding the client.

Build it with `createRemoteAttachmentService` from
`@powerhousedao/reactor-attachments/client`, pointed at the same Switchboard -
the package's root entry carries the Kysely, S3 and filesystem backends and is
server-only, so a browser bundle must import the `/client` subpath.

This prop is a wiring seam, and that is all it has been proven to be: the tests
assert that the service an app passes in reaches `useAttachmentService` below
the provider. No attachment has been read through the light client end to end.

## Bundling

Import from `@powerhousedao/reactor-browser/graphql-client`, not from the package
root. The subpath bundles in Next, Vite or anything else with no alias, stub or
other build configuration.

The root barrel re-exports the whole package, and part of that value-imports
`@powerhousedao/reactor`, whose single entry reaches `pg` (`dns`/`fs`/`net`/`tls`),
`@electric-sql/pglite` and `node:worker_threads`. A browser bundler has to
resolve all three the moment anything imports a value from the reactor, and
Turbopack fails on `node:worker_threads` before any app code runs. Nothing
reachable from the `/graphql-client` entry imports the reactor as a value: it
takes the reactor's types, which are erased at compile time, and mirrors the
handful of runtime values it needs in `src/reactor-interop.ts`.

Two rules keep it that way, both enforced by
`test/graphql-client/browser-entry.node.test.ts`:

- the entry re-exports from specific modules, never from a barrel - going through
  `src/hooks/index.ts` instead of the individual hook modules more than doubles
  the graph and adds `@renown/sdk`, `zod` and `lz-string`
- nothing on the entry's graph imports `@powerhousedao/reactor`, `pg`, `pglite`,
  `kysely` or a `node:` built-in as a value

The built entry imports exactly `react`, `document-model`, `graphql`,
`graphql-request`, `graphql-tag`, `graphql-ws/client`,
`@powerhousedao/shared/document-{model,drive}`, `change-case`, `remeda` and
`slug`. `test/test-fusion/` in this repo is a worked example: it imports the
subpath and carries no bundler configuration at all.

The package root still reaches the reactor, by design - Connect and Studio import
it that way and need the full runtime.

## Limitations

Known and deliberate. Nothing here is a bug report.

- **No offline or local-first writing.** No IndexedDB, no outbox, no optimistic
  state, no reconnect flush. A dispatch that fails is a failed dispatch.
- **`execute` costs two round trips.** One read for the baseline, one mutation.
- **No batch signing.** More than one action in a batch is pushed unsigned with
  a warning.
- **No point-in-time reads.** A `view.revision` throws in `get` and
  `getOperations`; the GraphQL read API does not honour it.
- **Slug-keyed cache entries are never invalidated.** Change events carry
  resolved ids. Read documents by id.
- **Concurrent dispatches can leave the cache one revision behind.** A forced
  refetch that arrives while another is in flight returns the pending one rather
  than chaining. The next server event repairs it, which in practice means
  realtime covers the gap.
- **A mixed-scope batch over-fetches.** The returned operations are windowed
  from the lowest head revision across the scopes the batch targets, so the
  other scopes come back from further behind than they need to.
- **No document-model or editor modules.** The provider populates neither
  `window.ph.vetraPackageManager` nor `window.ph.reactorClientModule`, so
  `useVetraPackages`, `useDocumentModelModules`, `useEditorModules` and
  `useEditorModuleById` return empty or `undefined`, and the exported `loadFile`,
  `addDocument`, `addFileWithProgress` and `copyNode` helpers throw or no-op for
  the same reason. Render editor components the app imports directly, and build
  actions the app declares itself.
- **Drive reads only, and jobs only on the class.** `read.drives` reads nodes
  through the Switchboard's `driveNodes`, `driveNode` and `driveDescendants`
  queries, which need a Switchboard configured with a node source, and takes
  drive ids, not slugs. There are no drive writes and no drive bootstrapping:
  `create(document, parentIdentifier?)` is the only parenting the hooks use.
- **Realtime degrades to local-only.** A socket that cannot be opened, or is
  refused because the Switchboard requires auth and the subscriber is anonymous,
  is logged once and ignored. The client keeps emitting its own changes. The
  failed socket is closed, so the next subscriber retries, but nothing
  subscribes on a sign-in of its own accord: an app that authenticates after
  mount and wants realtime back should remount the provider.
- **The attachment service is a wiring seam.** The prop reaches
  `useAttachmentService` below the provider and nothing more; no attachment has
  been read over this client end to end.
- **A write of this client's own is announced twice** - once locally, once by
  the server push - so the cache refetches twice. Harmless, and cheaper than
  tracking which events came back from a write of ours.
- **The server does not validate `prevOpHash`.** A wrong hash is accepted. It is
  worth stamping correctly, but it is not enforced at the boundary.
