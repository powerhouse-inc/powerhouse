---
title: Workflow runtime API
description: The `workflowRuntime` queries and mutations that Switchboard serves while workflows are on, for blocks and pieces, runs, triggers, webhooks, connections, secrets, and OAuth 2.0, with their arguments. Read it to drive workflows from a script, a test, or a coding agent.
---

# Workflow runtime API

Switchboard serves the workflow runtime as the `workflow-runtime` subgraph, at `/graphql/workflow-runtime` and in the supergraph at `/graphql`. Both roots have one field, `workflowRuntime`, which holds the fields below. The API is introspectable. The workflow and connection documents themselves are read and changed with the document APIs, not here.

When Switchboard enforces document permissions, send the request signed in. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

## Blocks and pieces

A `BlockInput` is `{ pieceName, pieceVersion, name, kind }`, where `kind` is `action` or `trigger`.

| Query | Returns |
| --- | --- |
| `pieceCatalog` | Every piece the Switchboard offers: the core piece, the package pieces, and the pieces of the registry and Activepieces. |
| `pieceActions(packageName, version)` | A piece's actions at one version. Without `version`, the installed or latest one. |
| `pieceTriggers(packageName, version)` | A piece's triggers at one version. |
| `pieceDetail(packageName, version)` | The full metadata of a piece. |
| `searchPieces(query, kind, sources, categories, limit)` | Pieces and their blocks that match `query`, grouped by piece. `sources` takes `local`, `registry` and `activepieces`. While `status` is `indexing`, ask again. |
| `blockDescriptor(block)` | The props, auth, and ports of one block. |
| `blockOptions(block, propName, input, connectionId, searchValue, reactorConnectionId, workflowId)` | The options of a dropdown prop, or the fields of a dynamic prop, for the current config. |
| `blockOutputTree(block, config)` | The shape of a block's output. |
| `stepOutputTree(workflowId, stepId)` | The shape of a draft step's output, from its last test when it has one. |
| `blockResolutions(workflowId)` | For each block of the draft: the version that runs, where it comes from, and the match: `exact`, `compatible`, `fallback`, `installed` or `missing`. |

## Runs

| Field | Kind | What it does |
| --- | --- | --- |
| `runs(workflowId, driveId, limit, excludeTriggerKinds)` | query | Recorded runs of one workflow or of every workflow in a drive, newest first. Each run has its `status`, `error`, `warnings`, and `steps`. |
| `runsPage(workflowId, driveId, excludeTriggerKinds, paging)` | query | The same list a page at a time. `paging` is `{ limit, cursor }`. |
| `run(id)` | query | One run. |
| `waitingRuns(driveId, workflowId, first)` | query | `WAITING` runs, each with its `waitpoints`. |
| `fire(workflowId, payload)` | mutation | Starts a run of an enabled workflow on its core `manual` trigger, and returns when the run ends. |
| `rerun(runId)` | mutation | Runs a failed run again as a new run. Steps that succeeded replay from the journal. |
| `cancelRun(runId)` | mutation | Cancels a `WAITING` or `PENDING` run. |
| `resolveWaitpoint(waitpointId, approved, reason)` | mutation | Approves or rejects an `approval` step, and resumes its run. Needs write access to the workflow. |
| `testTrigger(workflowId, payload, timeoutSeconds, driveId)` | mutation | Samples the draft trigger and saves the sample as its last test. A `webhook` trigger waits up to `timeoutSeconds`, 300 at most, for a request. |
| `cancelTriggerTest(workflowId)` | mutation | Stops a webhook trigger test that is waiting. |
| `testStep(workflowId, stepId, driveId)` | mutation | Runs one draft step against the last test outputs of the blocks it reads. `status` is `SUCCEEDED`, `FAILED` or `INDETERMINATE`. |

`INDETERMINATE` means a write the step asked for timed out and may have happened. Check the target before you run it again.

With `driveId`, `testTrigger`, `testStep` and `webhookEndpoint` wait up to 10 seconds for a workflow that hasn't synced to this Switchboard yet. After that, they fail with the extension `code: "WORKFLOW_SYNCING"` and `retryable: true`.

## Triggers and webhooks

| Field | Kind | What it does |
| --- | --- | --- |
| `triggerStates` | query | The state of each armed piece trigger: `status`, `nextPollAt`, `lastError`, `consecutiveFailures`, and for a renewing webhook trigger `nextRenewAt`, `renewError` and `renewFailures`. |
| `webhookEndpoint(workflowId, driveId)` | query | The workflow's webhook URL: `url`, `absoluteUrl` and `armed`. See [Receive webhooks in a workflow](08-wait-for-a-webhook.md). |
| `pollNow(workflowId)` | mutation | Runs the trigger now: a schedule fires, a polling trigger polls. `false` when the trigger isn't armed. |

## Connections and secrets

| Field | Kind | What it does |
| --- | --- | --- |
| `connections` | query | Every connection document: `id`, `name`, `connectorId`, `authType`, `status` and `accountLabel`. |
| `checkConnection(connectionId)` | mutation | Runs the piece's `validate`, then `getConnectionIdentifier`, and stores the result on the connection. Returns `ok`, `detail` and `accountLabel`. |
| `createSecret(value, label, documentId)` | mutation | Stores a secret for one connection or workflow document, and returns its `ref`. |
| `rotateSecret(ref, value)` | mutation | Replaces the value behind a `ref`. |
| `deleteSecret(ref)` | mutation | Destroys a secret. |
| `secret(ref)`, `secrets` | query | The metadata of secrets whose document the caller can read: `label`, `version`, `status` and the dates. Never the value. |
| `oauthRedirectUri` | query | The redirect URL to register with an OAuth 2.0 provider. |
| `startOAuth(connectionId, redirectUri, returnUrl)` | mutation | Opens an OAuth 2.0 sign-in with the connection's app. Returns `state`, `authorizationUrl`, `redirectUri`, and `expiresAt`. |
| `oauthAttempt(state)` | query | How a sign-in that `startOAuth` opened stands. |

See [Connections and secrets](07-connections-and-secrets.md).

## Access and host

| Query | Returns |
| --- | --- |
| `health` | `"ok"`. |
| `authEnforcement` | Whether Switchboard enforces document permissions. |
| `reactorIdentity` | The identity Switchboard signs as, for a signed-in caller. |
| `reactorAccessDenial(workflowId)` | Why the workflow's last publish got no reactor access, or `null`. |
| `host` | The `id` and `label` of the Switchboard. |
