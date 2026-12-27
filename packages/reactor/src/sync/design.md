## High Level Gql Sync Design

There are four main flows to handle: Inbox Add, Inbox Remove, Outbox Add, Outbox Remove. These operate differently in Switchboard (GqlResponseChannel) than on Connect (GqlRequestChannel).

### Gql Mutations

#### pushSyncOperations

- Requires only the envelope.
- No cursor updates.

#### pollSyncEnvelopes

##### Request Body

- `channelId` - The ID of the channel to poll.
- `outboxAck` - Used to acknowledge successful application of pulled operations.
- `outboxLatest` - Used to filter operations to return.

##### Response Body

- `envelopes` - A list of sync envelopes.
- `ackOrdinal` - The ordinal to acknowledge successful application of pushed operations.

## GqlRequestChannel

### Outbox

#### Add

1. The reactor fires a JOB_WRITE_READY event.
2. The SyncManager aggregates into batches.
3. When a batch is complete, the SyncManager finds the appropriate remotes and adds to their outboxes.
4. The GqlRequestChannel pushes the batch to the remote via a GraphQL mutation.

```mermaid
sequenceDiagram
    participant Reactor
    participant SyncManager
    participant GqlRequestChannel
    participant Remote

    Reactor->>SyncManager: JOB_WRITE_READY event
    SyncManager->>SyncManager: Aggregate into batch
    SyncManager->>GqlRequestChannel: Add to outbox
    GqlRequestChannel->>Remote: pushSyncOperations (GraphQL mutation)
```

#### Remove

1. The pollSyncEnvelopes GraphQL mutation returns an ackOrdinal.
2. The channel trims the outbox using the ackOrdinal.

```mermaid
sequenceDiagram
    participant GqlRequestChannel
    participant Remote

    GqlRequestChannel->>Remote: pollSyncEnvelopes (GraphQL mutation)
    Remote-->>GqlRequestChannel: response with ackOrdinal
    GqlRequestChannel->>GqlRequestChannel: Trim outbox using ackOrdinal
```

### Inbox

#### Add

1. The GqlRequestChannel polls the remote for new sync envelopes, using an ordinal.
2. The pollSyncEnvelopes GraphQL mutation returns a list of sync envelopes.
3. The GqlRequestChannel adds the sync envelopes to the inbox.
4. The SyncManager processes the sync envelopes as "load" jobs for the reactor.

```mermaid
sequenceDiagram
    participant GqlRequestChannel
    participant Remote
    participant SyncManager
    participant Reactor

    GqlRequestChannel->>Remote: pollSyncEnvelopes (ordinal)
    Remote-->>GqlRequestChannel: sync envelopes
    GqlRequestChannel->>GqlRequestChannel: Add to inbox
    SyncManager->>Reactor: Load jobs from inbox
```

#### Remove

1. The Reactor fires a JOB_LOAD_READY event.
2. The SyncManager aggregates into batches.
3. When a batch is complete, the SyncManager finds the appropriate remotes and trims the inbox.

```mermaid
sequenceDiagram
    participant Reactor
    participant SyncManager
    participant GqlRequestChannel

    Reactor->>SyncManager: JOB_LOAD_READY event
    SyncManager->>SyncManager: Aggregate into batch
    SyncManager->>GqlRequestChannel: Trim inbox
```

### GqlResponseChannel

### Outbox

#### Add

1. The reactor fires a JOB_WRITE_READY event.
2. The SyncManager aggregates into batches.
3. When a batch is complete, the SyncManager finds the appropriate remotes and adds to their outboxes.
4. Later, the pollSyncEnvelopes GraphQL resolver will return these operations as sync envelopes.

```mermaid
sequenceDiagram
    participant Reactor
    participant SyncManager
    participant GqlResponseChannel
    participant Client

    Reactor->>SyncManager: JOB_WRITE_READY event
    SyncManager->>SyncManager: Aggregate into batch
    SyncManager->>GqlResponseChannel: Add to outbox
    Note over GqlResponseChannel,Client: Later...
    Client->>GqlResponseChannel: pollSyncEnvelopes (resolver)
    GqlResponseChannel-->>Client: sync envelopes from outbox
```

#### Remove

1. The pollSyncEnvelopes resolver takes the ackOrdinal on the client's request and trims the outbox.

```mermaid
sequenceDiagram
    participant Client
    participant GqlResponseChannel

    Client->>GqlResponseChannel: pollSyncEnvelopes (with ackOrdinal)
    GqlResponseChannel->>GqlResponseChannel: Trim outbox using ackOrdinal
```

#### Idle holders

Every poll is the holder's sign of life. `SyncManager` stores its time in `sync_remotes.last_polled_at`, at most once a minute, so a restart still knows it. A row stored before that column counts as polled at the migration.

After `idleRemoteWindowMs` without a poll (10 minutes by default, 0 turns this off) a served remote is idle: startup, new writes and settled passes no longer read the operation index for it. Its row, cursor, holds and queued entries stay. The window has to be well above a minute, because a browser runs a hidden tab's timers about once a minute.

The next poll wakes it. Its outbox is derived from `latestOrdinal`, which is the stored cursor after a restart and the last derived ordinal otherwise. Other derivations of that remote wait until this one ends, so no entry is queued twice, and a settled pass then covers what they left.

An idle remote stays owed what it has not acknowledged: `pendingDelivery` reads the stored cursor, so a purge marker never looks delivered because its remote is idle.

#### Unused remotes

With `unusedRemoteRetentionMs` set, an hourly sweep removes served remotes not polled for that long. The first sweep runs an hour after startup, so clients can poll after a long outage. A client whose remote is gone gets "Channel not found", registers again under its own id and sends its outbox again.

A remote is kept while an inbox item, a dead letter or a received marker of it exists, while its outbox is derived, and while it owes a purge confirmation. `pendingDelivery` lists the remotes there are, so removing one that never confirmed would make the purge look delivered.

### Inbox

#### Add

1. The pushSyncOperations resolver finds the appropriate remotes and adds to their inboxes.
2. The SyncManager processes the sync envelopes as "load" jobs for the reactor.

```mermaid
sequenceDiagram
    participant Client
    participant GqlResponseChannel
    participant SyncManager
    participant Reactor

    Client->>GqlResponseChannel: pushSyncOperations (resolver)
    GqlResponseChannel->>GqlResponseChannel: Add to inbox
    SyncManager->>Reactor: Load jobs from inbox
```

#### Remove

1. The Reactor fires a JOB_LOAD_READY event.
2. The SyncManager aggregates into batches.
3. When a batch is complete, the SyncManager finds the appropriate remotes and trims the inbox.

```mermaid
sequenceDiagram
    participant Reactor
    participant SyncManager
    participant GqlResponseChannel

    Reactor->>SyncManager: JOB_LOAD_READY event
    SyncManager->>SyncManager: Aggregate into batch
    SyncManager->>GqlResponseChannel: Trim inbox
```

## Ordinal Semantics

Ordinals are local to each reactor instance. Each reactor has its own operation
index that assigns monotonically increasing ordinals to operations as they are
committed. The same logical operation has different ordinals on different reactor
instances.

The `pollSyncEnvelopes` exchange uses ordinals from two different frames of
reference:

| Field                        | Direction             | Whose ordinals? | Purpose                                                          |
| ---------------------------- | --------------------- | --------------- | ---------------------------------------------------------------- |
| `outboxAck` (request)        | Client -> Switchboard | Switchboard's   | Client acknowledges switchboard outbox operations it has applied |
| `outboxLatest` (request)     | Client -> Switchboard | Switchboard's   | Highest switchboard ordinal the client has seen                  |
| `ackOrdinal` (response)      | Switchboard -> Client | Client's        | Switchboard acknowledges client-pushed operations it has applied |
| envelope ordinals (response) | Switchboard -> Client | Switchboard's   | Ordinals on outbox operations for the client to track            |

`ackOrdinal` must be in terms of the client's ordinals because the client uses
it to trim its outbox (`trimMailboxFromAckOrdinal`), and the outbox items have
ordinals from the client's operation index.

`outboxAck` is in terms of the switchboard's ordinals because the switchboard
uses it to trim its outbox.

This means the client's ordinals must be preserved through the push path
(`pushSyncEnvelopes`) so that the switchboard's inbox mailbox can track them
and return the correct `ackOrdinal` in the poll response.
