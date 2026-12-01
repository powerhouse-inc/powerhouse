---
title: Subscribe to changes
description: Receive document changes with `documentChanges` and job updates with `jobChanges` from Switchboard, over WebSocket with `graphql-ws` at `/graphql/subscriptions` or over server-sent events at a `/stream` path. Read it when a client must react to changes instead of polling.
---

# Subscribe to changes

The reactor subgraph has two subscriptions. `documentChanges` sends an event when a document is created, deleted, changed or moved. `jobChanges` sends each status of one job. A client receives them over WebSocket or over server-sent events.

## documentChanges

```graphql
subscription InvoiceChanges {
  documentChanges(search: { type: "acme/invoice" }) {
    type
    documents {
      id
      name
      revisionsList {
        scope
        revision
      }
    }
    context {
      parentId
      childId
    }
  }
}
```

`type` is one of `CREATED`, `DELETED`, `UPDATED`, `PARENT_ADDED`, `PARENT_REMOVED`, `CHILD_ADDED` and `CHILD_REMOVED`. `documents` holds the documents the change touched, with every `PHDocument` field of [Read documents over GraphQL](02-read-documents-over-graphql.md). `context` names the parent and the child of a relationship change.

`search` narrows the events:

- `type` keeps the events that touch a document of that type.
- `parentId` keeps the events whose `context.parentId` is that id, such as a document added to a drive.

Without `search`, you get every event the authorization policy lets you read.

## jobChanges

After `executeAsync`, follow the job by its id:

```graphql
subscription Job($jobId: String!) {
  jobChanges(jobId: $jobId) {
    jobId
    status
    result
    error
  }
}
```

The job is done at `READ_READY` or `FAILED`. `WRITE_READY` comes before `READ_READY` and isn't final.

## Subscribe over WebSocket

Switchboard serves every subscription at one WebSocket URL, `/graphql/subscriptions`, with the `graphql-ws` protocol. It sends each operation to the subgraph whose `Subscription` type has the operation's fields, so the URL is the same for the reactor subgraph and the project's own subgraphs.

With the `graphql-ws` package:

```ts
import { createClient } from "graphql-ws";

const client = createClient({ url: "ws://localhost:7491/graphql/subscriptions" });

const unsubscribe = client.subscribe(
  { query: 'subscription { documentChanges(search: { type: "acme/invoice" }) { type documents { id name } } }' },
  {
    next: (event) => console.log(event.data),
    error: (error) => console.error(error),
    complete: () => console.log("done"),
  },
);
```

Call `unsubscribe()` to stop. The port is Switchboard's: `switchboardPort` in `.ph/vetra-runtime.json` while Vetra runs.

## Subscribe over server-sent events

Each subgraph that has subscriptions also serves them at its path plus `/stream`, such as `/graphql/r/stream`. `/graphql/stream` serves the subscriptions of every subgraph, merged. Send one `POST` per subscription, with `Accept: text/event-stream` and a GraphQL body:

```bash
curl -N http://localhost:7491/graphql/r/stream \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  -d '{"query":"subscription { jobChanges(jobId: \"<jobId>\") { status error } }"}'
```

The response stays open. Each event arrives as `event: next` with the result in `data`, and the stream ends with `event: complete`. The server follows the `graphql-sse` protocol in its distinct connections mode, so `createClient` of the `graphql-sse` package works too.

## Who receives events

An event reaches a subscriber only when Switchboard's authorization policy lets the subscriber read every document the event names. A `jobChanges` event needs read access to the job's document. With auth off, every subscriber receives every event. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

To serve a subscription of your own, add a `subscription` field to a subgraph. See [Define a subgraph's schema](../06-subgraphs/02-define-the-schema.md).
