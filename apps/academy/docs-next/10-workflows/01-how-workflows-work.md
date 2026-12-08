---
title: How workflows work
description: What a workflow document holds, how a trigger starts a run, how steps call the actions of pieces, where the code of a piece runs, and what the run journal and the workflow policy do. Read it before you build a workflow or a piece.
---

# How workflows work

A workflow runs steps when something happens: a document changes, a schedule comes due, a webhook arrives, or a person clicks **Run now**. Switchboard runs workflows. People build them in Workflow Studio, a drive app in Connect.

## The packages

| Package | What it holds |
| --- | --- |
| `@powerhousedao/workflow` | The `powerhouse/workflow` and `powerhouse/connection` document models, the Workflow Editor, the Connection Editor, Workflow Studio, and two pieces: Powerhouse Reactor and AI. |
| `@powerhousedao/reactor-workflow` | The engine that Switchboard runs: triggers, runs, the run journal, secrets and the worker processes that run pieces. |
| `@powerhousedao/pieces-framework` | The API to write a piece: `createPiece`, `createAction`, `createTrigger`, `Property` and `PieceAuth`. It is a copy of the Activepieces framework, with Powerhouse additions. |

A project doesn't install the first two. Switchboard loads both when its workflows plugin is on, and Connect loads `@powerhousedao/workflow` when its workflows plugin is on. See [Turn on workflows](02-turn-on-workflows.md).

## A workflow is a document

A workflow is a `powerhouse/workflow` document in a drive. Its global state holds:

- `trigger`: the block that starts a run, with its config.
- `steps`: the blocks a run executes. Each step has a `key` that expressions use, such as `steps.lookup.output`.
- `edges`: which step follows which. An edge leaves a step from a port, such as `next`, `error`, or `true` and `false` for a branch.
- `variables`: named values a run reads as `variables.<key>`.
- `policy`: concurrency, timeout, retries, and what a failure does.
- `published`: the snapshot that runs execute.
- `status`: `DRAFT`, `ENABLED`, `DISABLED` or `ARCHIVED`.

Every change to the trigger, the steps, the edges, the variables or the policy changes the draft and increments `version`. A change of name, description or status doesn't. `PUBLISH_WORKFLOW` copies the draft into `published`. Runs execute the published copy, so a draft edit changes nothing until the next publish. A trigger fires only while the workflow is `ENABLED`, and a workflow can't be enabled before its first publish.

## Blocks and pieces

A step names its block with three fields: `pieceName`, `pieceVersion` and `actionName`. A trigger has `triggerName` instead of `actionName`. A piece is a package of actions and triggers. A run can use:

- The core piece, `@powerhousedao/piece-core`, which every Switchboard has: `branch`, `router`, `loop`, `assert`, `delay`, `approval`, `stop` and `waitForWebhook`, and the triggers `manual`, `schedule` and `webhook`.
- The Powerhouse Reactor piece, `@powerhousedao/piece-reactor`, which reads and writes documents. See [Use the reactor piece](04-use-the-reactor-piece.md).
- The AI piece, `@powerhousedao/piece-ai`.
- The pieces of the project and of installed packages, in their `pieces/` folders. See [Create a piece](05-create-a-piece.md).
- Pieces from the package registry, from Activepieces, and from npm.

`pieceVersion` is an exact version. When the reactor doesn't have that version, it runs the closest version it finds and records the match on the step. A run fails only when no source has the piece or its block.

## What happens in a run

1. A trigger fires. The runtime records a run with the trigger's payload before any step runs.
2. The run starts at the trigger's `next` edge. Each step waits until every inbound edge is decided, and runs when one of them was taken.
3. Before a step runs, the runtime resolves the `{{ }}` expressions in its config against the trigger payload, the outputs of earlier steps, and the variables.
4. The step's action runs and returns its output. The step then leaves on a port: `next` on success, `error` on failure, or the port the block chose.
5. A step that fails with no `error` edge fails the run.

A step can pause the run: `delay`, `approval`, and `waitForWebhook` suspend it until a time, a decision, or a request. A paused run has the status `WAITING`.

## Where piece code runs

Switchboard runs the code of every piece except the core piece in a separate Node.js child process. A pool of child processes serves every workflow. The core piece is part of the runtime and runs in Switchboard's own process. Piece code is trusted: what a piece keeps in module state stays in the child process for the next request.

A child process can't reach private or loopback addresses, such as a service on `localhost`. `PH_WORKFLOWS_EGRESS_ALLOW_ADDRESSES` widens that rule. See [Turn on workflows](02-turn-on-workflows.md#settings-for-a-deployment).

## Connections and secrets

A step that signs in to a service names a `powerhouse/connection` document. The document holds the non-secret settings and references to secrets. The runtime stores the secret values encrypted, outside every document. A step that reads or writes documents names a reactor connection, a connection document of the auth type `REACTOR`. See [Connections and secrets](07-connections-and-secrets.md).

## The run journal

The runtime records each run and each step in Switchboard's relational database, not in documents: the resolved input, the output, the port, the error, and the start and end times. Workflow Studio shows the runs. The `runs` query returns them. See [Workflow runtime API](10-workflow-runtime-api.md). The runtime deletes finished runs after 30 days.

## The policy

The `policy` block of a new workflow sets these values:

| Field | Initial value | Effect |
| --- | --- | --- |
| `concurrency` | `QUEUE` | A firing waits while another run of the workflow executes. `SINGLETON` cancels the firing instead. `PARALLEL` runs both, up to `maxParallelRuns`. |
| `onFailure` | `PARK` | After a run that its trigger started fails, the trigger stops firing until you publish again or turn the workflow off and on. `NOTIFY` logs an error. `IGNORE` does nothing. |
| `runTimeoutSeconds` | `3600` | The deadline of a run, counted from the firing. Past it, the run ends `CANCELLED`. |
| `defaultRetry` | `maxAttempts: 1` | The retry of a step that sets none. With one attempt, the action's own default applies. |

The runtime ignores `retainRunsDays` and `journalAsDocument`.

## One Switchboard runs workflows

When several Switchboard processes share a database, one of them runs the workflows. It holds a lease in the database. Another process with workflows on starts without the workflow runtime, logs a warning that names the owner, and tries to take the lease again every 20 seconds.
