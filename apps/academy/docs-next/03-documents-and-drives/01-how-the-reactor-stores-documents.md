---
title: How the reactor stores documents
description: The write path from a submitted action to a stored operation, the job stages, the read models that answer reads, and what a read sees after a write. Read it to understand when a write is visible and where processors fit.
---

# How the reactor stores documents

A reactor stores a document as its operations, not as its state. Every change is an action that a job carries through one write path. Reads never replay those operations. They answer from read models, which the reactor keeps current after each write. Connect and Switchboard each run a reactor.

## The write path

A write starts in code that calls the reactor client, such as `write.execute(documentId, "main", actions)`. The reactor moves it through these steps:

1. **Submit.** The client signs the actions and puts a job in the queue. The call resolves here, when the job is accepted. Nothing has been stored yet.
2. **Queue.** The queue runs the jobs of one document one at a time, in order. Jobs of different documents run in parallel.
3. **Execute.** The job executor checks each action's signature and, when the reactor enforces policies (the `authEnforcement` feature flag) and the document has one, whether the signer may run the action. It loads the document's current state and runs the reducer.
4. **Store.** The executor writes the new operations to the operation store in one transaction. The reactor emits `JOB_WRITE_READY`, and the job's status becomes `WRITE_READY`.
5. **Index.** The read models index the new operations. When all of them hold the operations, the reactor emits `JOB_READ_READY`, and the job's status becomes `READ_READY`.
6. **Notify.** After `READ_READY`, the reactor calls the callbacks of `subscribe` and delivers the operations to processors.

Operations that arrive from another reactor take the same path. The sync manager submits them as load jobs, and the executor checks and stores them like local ones. See [Sync drives between reactors](07-sync-drives.md).

When a document's state isn't in the executor's cache, the executor starts from the nearest keyframe, a stored snapshot of the state, and replays the operations after it. A host can tune how often it writes keyframes. See [Manage keyframes](../11-hosts/06-manage-keyframes.md).

## Job stages

A job is in one of five states:

| Status | Meaning |
| --- | --- |
| `PENDING` | The job is in the queue. |
| `RUNNING` | The executor is running the job. |
| `WRITE_READY` | The operations are in the operation store. |
| `READ_READY` | Every read model that reads wait for holds the operations. A job ends here when it succeeds. |
| `FAILED` | The job failed. Nothing it carried is stored. |

`READ_READY` and `FAILED` are the two final states. `WRITE_READY` is not final: wait for `READ_READY` before you read.

A reducer error doesn't fail the job. The operation is stored with its error, the other actions of the job still apply, and the job reaches `READ_READY`. `job.result.actions` holds the outcome of each action. The outcome of a reducer error has the message. On a base-reducer 2 document it also has the `name` and `code` of the [declared error](../02-document-models/05-operation-errors.md#recognize-an-error). The operation store keeps the message only.

A job fails when it cannot run, for example because its document was deleted, or when the document's policy denies one of its actions. Then none of its actions are stored. An operation that arrives by sync is different: when the policy denies it, the reactor stores it with a `deniedReason`, and it changes nothing. The executor retries some failures before it gives up.

Code that writes waits for a stage in one of two ways:

- The write handle that a write returns has `written` and `readable` promises. `written` resolves at `WRITE_READY`, `readable` at `READ_READY`. Both reject with `JobFailedError` when the job fails. `handle.document()` waits for `readable` and reads the updated document.
- `read.getJobStatus(jobId)` returns the job as it stands. `read.waitForJob(jobId)` resolves at `READ_READY` or `FAILED`. It resolves with a failed job instead of rejecting.

[Read and write documents in a resolver](../06-subgraphs/03-read-and-write-documents.md) shows the write handle in a subgraph. [Reactor client reference](02-reactor-client-reference.md) lists every write and its handle.

## Read models

A read model is a store that the reactor fills from operations, shaped for one kind of question. Every reactor registers two:

| Name | Holds | Answers |
| --- | --- | --- |
| `document-view` | One snapshot per document: its header and the state of each scope. It also maps slugs to ids. | `get`, `getMany`, `find`, `resolveIdOrSlug` |
| `document-indexer` | The relationships between documents, as a directed graph. Drives link their files and folders to the drive with the type `"child"`. | Relationship reads, and which documents a cascading delete removes |

Because the document view stores each scope's state after every operation, a read costs the same for a document with ten operations as for one with ten thousand.

A processor reads both through `module.getReadModel("document-view")` and `module.getReadModel("document-indexer")`. These return raw snapshots and edges, without the read checks that the reactor client applies. See [Create a processor](../07-processors/02-create-a-processor.md).

## Processors are your read models

The built-in read models answer questions about single documents and their links. Questions across many documents, such as totals per month or every invoice of one customer, need a store shaped for them. In a project, that store is a processor: it receives every operation of the documents it filters for and writes rows to a relational database or series to the analytics store. See [How processors work](../07-processors/01-how-processors-work.md).

Processors run after `READ_READY`, so a write handle's `readable` doesn't wait for them. Delivery is at least once and in order within one document's scope and branch. Write a processor so that it can receive an operation twice.

## What a read sees after a write

The read models lag the operation store by the time indexing takes. A read that runs between `WRITE_READY` and `READ_READY` can miss the write.

- To read your own write, wait for `readable`, or call `handle.document()`.
- To bound a read elsewhere, pass the receipt's `token` to the read. `readable` and `written` resolve with a receipt that holds the token. A read that takes a `consistencyToken`, such as `read.get(id, view, signal, receipt.token)`, waits until the read models hold every operation that the token names. This works on any reactor that serves the same store.
- A read with no token returns what the read models hold now. Use it when the caller didn't write.

A processor's tables are eventually consistent. No token covers them.

## Why the reactor separates writes and reads

Storing operations keeps the full history of a document. That history is what sync sends to other reactors, what undo works on, and what an audit reads. Replaying it for every read would make reads slower as documents grow, so the reactor writes each change once and indexes it into read models that answer in one lookup. The cost is the gap between `WRITE_READY` and `READ_READY`, which the write handle and the consistency token close for the callers who need it.
