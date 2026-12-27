---
title: Sync drives between reactors
description: How a reactor syncs a drive with another reactor through remotes and channels, how to add a Switchboard drive in Connect, and how to show sync status, connection state, and failed operations. Read it when a drive must stay in step across Connect and Switchboard.
---

# Sync drives between reactors

A reactor syncs drives with other reactors, such as Connect in a browser with a Switchboard. Each reactor stores the operations, and sync copies the operations that one side has and the other lacks. The unit of sync is a drive: the drive document and every document in it.

## Remotes and channels

The sync manager of a reactor holds one remote per synced drive. A remote has:

- a name, unique on the reactor;
- a collection, the drive it syncs, written as `DriveCollectionId.forDrive(driveId)`;
- a channel, the transport to the other reactor. Connect and Switchboard use the `"gql"` channel, which sends and polls operations over Switchboard's GraphQL endpoint.

A channel has three mailboxes:

| Mailbox | Holds |
| --- | --- |
| Outbox | Local operations that the other reactor hasn't confirmed. The sync manager adds them after `JOB_WRITE_READY`. |
| Inbox | Operations received from the other reactor. The sync manager submits them as load jobs, which take the same write path as local writes. |
| Dead letter | Operations that failed to apply or to send. |

A remote's `pollBehavior` is `PollBehavior.Auto`, which polls on a schedule, or `PollBehavior.Manual`, which pulls only when you call `syncManager.triggerPull(name)`.

## Add a Switchboard drive in Connect

`addRemoteDrive(url, driveId?, options?)` from `@powerhousedao/reactor-browser` adds a remote for a drive that a Switchboard serves. `url` is the drive's address, `https://<switchboard>/d/<drive-id-or-slug>`. It reads the drive's GraphQL endpoint from that address, adds a remote unless one exists for the drive, and returns the drive's id.

```ts
import { addRemoteDrive } from "@powerhousedao/reactor-browser";

const driveId = await addRemoteDrive(
  "https://switchboard.example.com/d/acme-invoices",
  undefined,
  { awaitInitialSync: true },
);
```

With `awaitInitialSync: true`, it resolves once the drive is readable in Connect, or fails after `initialSyncTimeoutMs`, 30 seconds by default. Without it, it resolves when the remote is added, before the drive arrives. When the Switchboard refuses the caller, Connect opens its sign-in modal and the call throws.

## Show sync status

The sync manager tracks a status per document:

| `SyncStatus` | Meaning |
| --- | --- |
| `SYNCED` | Nothing waits in a mailbox. |
| `OUTGOING` | Local operations wait to be sent. |
| `INCOMING` | Received operations wait to be applied. |
| `OUTGOING_AND_INCOMING` | Both. |
| `ERROR` | An operation of the document is in a dead letter. |

In Connect, read it through these exports of `@powerhousedao/reactor-browser`:

- `useSync()` returns the sync manager, or `undefined` before Connect has one. `syncManager.getSyncStatus(documentId)` returns the status, or `undefined` for a document that never synced. `syncManager.onSyncStatusChange((documentId, status) => ...)` returns a function that stops the callback.
- `getSyncStatus(documentId, sharingType)` resolves to the status as Connect shows it: `"SUCCESS"`, `"SYNCING"`, `"ERROR"`, `"INITIAL_SYNC"`, `"CONFLICT"` or `"MISSING"`. It resolves to `undefined` for a drive whose `sharingType` is `"LOCAL"`.
- `useSyncList()` returns the remotes. Each has `meta`, with `name`, `collectionId` and `options`, and `channel`.

`SyncStatusIcon` from `@powerhousedao/design-system/connect` renders the icon for a Connect status: `<SyncStatusIcon syncStatus="SYNCING" />`.

## Show the connection state

`useConnectionStates()` returns a map from remote name to the channel's connection state. `useConnectionState(remoteName)` returns one. A state has `state`, which is `"connecting"`, `"connected"`, `"disconnected"`, `"reconnecting"` or `"error"`, and `failureCount`, the failures since the last success. `requiresAuth` is `true` while the other reactor refuses the caller. The channel goes on asking, at growing intervals of up to five minutes, and `authRefusalCount` is the number of refusals in a row. `syncManager.triggerPull(name)` asks at once.

`ConnectionStateBadge` from `@powerhousedao/design-system/connect` renders a state as a badge. Here `remote` is an entry of `useSyncList()`:

```tsx
const connection = useConnectionState(remote.meta.name);
return connection ? (
  <ConnectionStateBadge
    state={connection.state}
    failureCount={connection.failureCount}
  />
) : null;
```

`useDriveSystemInfo(drive)` returns the version, git hash and host of the Switchboard that serves a drive. Its `status` is `"ready"` with those fields, `"loading"`, `"error"` with a `message`, or `"local"` for a drive with no remote.

## Failed operations

An operation that the other reactor refuses, or that this reactor cannot apply, moves to the channel's dead letter. Its document's status becomes `ERROR`. For most failures, the sync manager also holds back the document's further received operations until the dead letter is retried or cleared, so the operations after the failed one don't apply out of order.

An operation the other reactor refuses because it doesn't know the caller, for example with a 401 for an expired token, or while nobody is signed in, isn't a failed operation. It stays in the channel's outbox, `pushBlocked` is `true`, and the channel sends it again with a fresh token at growing intervals of up to five minutes. `syncManager.triggerPull(name)` sends it at once. Connect does that when someone signs in and when its tab becomes visible.

Versions up to 6.3.12 gave such an operation up. When the reactor starts, it sends each document this happened to again, with everything edited since, and removes the dead letter once the other reactor has it.

To see the failed operations in Connect, open **Settings**, then **About**, and select **Open Inspector**. On the **Remotes** tab, each remote's channel lists them under **Dead Letter**. The Inspector shows them but doesn't retry or clear them.

To retry or clear one in code, use the sync manager's admin methods:

- `listDeadLetters(remoteName, cursor, limit)` resolves to a page of the remote's dead letters.
- `requeueDeadLetter(remoteName, id)` retries one. The document's held-back operations apply once the remote has no dead letters left for it.
- `clearDeadLetter(remoteName, id)` drops one from the dead letter and from storage.

The sync manager that `useSync()` returns in Connect, and a subgraph's `this.syncManager`, implement these methods, but both are typed as `ISyncManager`. Their types are `ISyncInspector` and `ISyncAdmin` from `@powerhousedao/reactor`. No GraphQL mutation retries or clears a dead letter.

## Sync on the server

A subgraph reaches Switchboard's sync manager through `this.syncManager`. It has the same `list`, `getByName(name)`, `getById(id)`, `getSyncStatus(documentId)` and `onSyncStatusChange` as in Connect, and `add` and `remove` for remotes. See [Read and write documents in a resolver](../06-subgraphs/03-read-and-write-documents.md).
