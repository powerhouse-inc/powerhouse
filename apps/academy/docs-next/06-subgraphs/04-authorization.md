---
title: Check the caller in a subgraph
description: Find out who calls a subgraph, check read, write and create access with the `assertCan*` methods, filter lists to what the caller may read, restrict a field to admins, and see how Switchboard's authorization policy decides. Read it when a resolver reads or changes documents the caller names.
---

# Check the caller in a subgraph

A resolver knows the caller from `request.user` and checks access with methods of `subgraph`. Switchboard's authorization policy decides each check, so the same resolver code is correct on a local Switchboard and on a protected one.

## Identify the caller

`request.user` is the authenticated caller:

| Field | Value |
| --- | --- |
| `address` | The caller's address. |
| `chainId`, `networkId` | The chain of that address. |
| `appKey` | The `did:key` of the client instance that issued the request's token. |

`request.user` is `undefined` for an anonymous caller. It is also `undefined` when Switchboard reads no tokens, which is the default. Switchboard reads tokens with `AUTH_ENABLED=true` or `RESOLVE_CALLER_IDENTITY=true`.

## Authorization policies

Switchboard's auth settings choose one authorization policy. The table names them by their environment variables.

| Variables | Policy | Who passes a check |
| --- | --- | --- |
| None (the default) | `OPEN` | Every caller, anonymous included. |
| `AUTH_ENABLED=true` | `ADMIN_ONLY` | The addresses in `ADMINS`, a comma-separated list. |
| `AUTH_ENABLED=true` and `DOCUMENT_PERMISSIONS_ENABLED=true` | `DOCUMENT_PERMISSIONS` | Admins, and other callers by each document's protection and grants. |

Under `OPEN`, every check below passes. Write the checks anyway. They take effect when the subgraph runs on a Switchboard with authentication on.

## Check access to a document

Call the check before you read or write a document whose id or slug comes from the arguments. A denied check throws, and the client gets a `FORBIDDEN` error.

| Method | Checks that the caller may |
| --- | --- |
| `subgraph.assertCanRead(identifier, request)` | Read the document. |
| `subgraph.assertCanWrite(identifier, request)` | Write to the document. |
| `subgraph.assertCanExecuteOperation(identifier, operationType, request)` | Dispatch one action type, such as `"ADD_ITEM"`, to the document. |

Each returns a handle, an `AuthorizedDocumentHandle`. Read or write with `handle.fetchIdentifier`, not with the argument. Under `DOCUMENT_PERMISSIONS`, the check resolves a slug to the document's id, so the fetch uses the document the check approved.

A caller that passes by policy gets no per-document check: every caller under `OPEN`, and the addresses in `ADMINS` under the other policies. Their handle keeps the argument as given. `handle.isResolved` is then `false`, and `handle.canonicalId()` throws. To get the document's id in every case, call `subgraph.resolveCanonicalDocumentId`. See [Read and write documents in a resolver](03-read-and-write-documents.md).

```ts
// subgraphs/todo-search/index.ts, an entry in getSchema
schema.mutation("todoSearchRename", {
  args: {
    documentId: ph.String({ required: true }),
    name: ph.String({ required: true }),
  },
  type: ph.Boolean({ required: true }),
  resolve: async ({ args, request, subgraph }) => {
    const handle = await subgraph.assertCanWrite(args.documentId, request);
    const write = await request.clients.write.rename(
      handle.fetchIdentifier,
      args.name,
    );
    await write.readable;
    return true;
  },
}),
```

To create a document under a parent, such as a drive, check write access on the parent. To create a document with no parent, call `subgraph.assertCanCreate(request)`. It throws `AuthenticationRequiredError` (code `UNAUTHENTICATED`) for an anonymous caller who may not create, and `ForbiddenError` for anyone else who may not.

## Filter lists of documents

- `subgraph.filterReadableDocumentIds(ids, request)` returns the ids or slugs in `ids` that the caller may read, in their order. Use it for ids that come from your own tables.
- `subgraph.readableByHost(items, request)` returns the items the caller may read. Each item's `id` is a document id, not a slug.
- `subgraph.canReadDocument(documentId, request)` returns `true` when the caller may read the document. It takes a document id, as `resolveCanonicalDocumentId` returns it, and resolves no slug.
- For rows of a processor's tables in one drive, use `subgraph.indexAccess` with `applyReadableFilter`. See [Serve processor data from a subgraph](05-serve-processor-data.md).
- For rows across drives, pass `subgraph.readableFilter(request)` to `applyReadableFilter` instead. It matches every row under `OPEN` and for the addresses in `ADMINS`, and no row for other callers under `ADMIN_ONLY`.

## Read the policy

`subgraph.authorizationService.config.policy` is the policy the Switchboard runs. Compare it with the `AuthorizationPolicy` values from `@powerhousedao/reactor-api`: `AuthorizationPolicy.OPEN`, `AuthorizationPolicy.ADMIN_ONLY` and `AuthorizationPolicy.DOCUMENT_PERMISSIONS`.

```ts
// subgraphs/todo-search/index.ts, in a resolver
const open =
  subgraph.authorizationService.config.policy === AuthorizationPolicy.OPEN;
```

## Refuse a revoked credential at once

Switchboard caches the result of each credential check. A subgraph that stores a revocation calls `subgraph.credentials.invalidateCredential(address, chainId, appDid)` after it stores it. `chainId` and `appDid` are optional and narrow what it drops. The Switchboard then refuses the credential on the next request, and checks again the WebSocket connections that use it. The call returns the number of cache entries it dropped. It acts on this Switchboard process only. Other replicas keep their cache until it expires. On a Switchboard without authentication, it does nothing.

## Restrict a field to admins

`subgraph.isListedAdmin(request)` is `true` when the caller's address is in `ADMINS`. It ignores the policy, so under `OPEN` it is `false` for a caller who isn't listed.

```ts
// subgraphs/todo-search/index.ts, in a resolver
if (!subgraph.isListedAdmin(request)) {
  throw new ForbiddenError("to read the report");
}
```

Import `ForbiddenError` and `AuthenticationRequiredError` from `@powerhousedao/reactor-api`. `ForbiddenError` adds the text you pass to its message, after the standard forbidden message.
