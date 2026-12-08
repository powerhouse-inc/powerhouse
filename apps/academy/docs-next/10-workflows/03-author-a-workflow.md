---
title: Author a workflow
description: Build a workflow in Workflow Studio or with document operations, write `{{ }}` expressions that read the trigger, earlier steps and variables, test the steps, publish, and turn the workflow on. Read it when you build or change a workflow.
---

# Author a workflow

A workflow is a `powerhouse/workflow` document. Build it in Workflow Studio, or dispatch its operations from code or a coding agent. Either way, the runtime runs only the published copy, and only while the workflow is on.

## Build it in Workflow Studio

1. Open the **Workflows** drive in Connect. See [Turn on workflows](02-turn-on-workflows.md).
2. Click **New workflow**.
3. Choose the trigger, and fill in its form.
4. To check the trigger's output, click **Test trigger**. Later steps then offer the fields of that output.
5. Click **Add step**, choose a block, and fill in its form. Repeat for each step.
6. To run one step against the last test outputs of the blocks it reads, click **Test step**.
7. Click **Publish**. Studio disables it while the workflow has no trigger or a step misses a required field.
8. Turn on the workflow's switch, which shows **Off** until then. Studio enables the switch after the first publish.

For a workflow with the core `manual` trigger, **Run now** in the runs view starts a run. When the trigger declares inputs, **Run now** asks for them first.

A block that declares reactor access needs a reactor connection. A block that signs in to a service needs a connection. Both fields offer to create one. See [Connections and secrets](07-connections-and-secrets.md).

## Read values with expressions

Every string in a step's config can hold `{{ }}` expressions, including strings nested in objects and arrays. An expression is a path into the run's scope:

| Path | Value |
| --- | --- |
| `{{trigger.payload.<field>}}` | A field of the trigger's payload. |
| `{{steps.<key>.output.<field>}}` | A field of an earlier step's output, by the step's `key`. |
| `{{steps.<key>.error}}` | Why an earlier step failed. An `error` edge reads it. |
| `{{variables.<key>}}` | A workflow variable. |

The rules:

- A field that is one expression and nothing else takes the raw value. `{{steps.count.output.total}}` passes a number. In other text, each expression becomes text. `null` becomes an empty string, and an object or an array becomes JSON.
- Brackets read keys that aren't plain names, and array items: `{{steps.fetch.output.headers["content-type"]}}`, `{{steps.list.output.items[0]}}`.
- A path that names nothing fails the step with `Unresolved reference {{steps.x.output.y}}`. A `?` at the end makes a missing value `null`: `{{steps.x.output.y?}}`.
- `||` takes the first term that isn't `null` or `""`: `{{steps.lookup.output.name || trigger.payload.name || 'unknown'}}`.
- `\{{` writes a literal `{{`.

An expression is a path and nothing more. Comparisons, conditions and function calls don't run. To decide, use the core `branch` or `router` block. An edge's `condition` is an expression too. The edge is taken when the result is truthy in JavaScript and isn't the string `"false"` or `"0"`. A condition with a missing path fails the run.

## Use the core blocks

The core piece, `@powerhousedao/piece-core`, has these blocks:

| Block | Kind | What it does |
| --- | --- | --- |
| `manual` | trigger | Fires from **Run now** or the `fire` mutation. Optional `inputs` declare the fields of the payload. |
| `schedule` | trigger | Fires on a five-field cron expression, or every so many `minutes`, `hours` or `days`, in a time zone. |
| `webhook` | trigger | Fires on an HTTP request to the workflow's URL. See [Receive webhooks in a workflow](08-wait-for-a-webhook.md). |
| `branch` | action | Compares `left` and `right` with an `operator`, and leaves on `true` or `false`. |
| `router` | action | Tests a list of conditions and leaves on the first match, `branch_1` to `branch_N`, or on `otherwise`. |
| `loop` | action | Runs the steps on its `each` edges once per item of `items`, then leaves on `next`. |
| `assert` | action | Fails the step when `value` is empty or rejected. |
| `delay` | action | Pauses the run for a time, or until a date. |
| `approval` | action | Pauses the run until a person approves or rejects it in Workflow Studio. |
| `stop` | action | Ends the run as `SUCCEEDED`, with an optional HTTP response. |
| `waitForWebhook` | action | Pauses the run until a request reaches its resume URL. |

## Build it with operations

To build a workflow from code or with a coding agent, create a `powerhouse/workflow` document and dispatch these actions in the `global` scope, in this order:

1. `SET_WORKFLOW_NAME`, and `SET_WORKFLOW_DESCRIPTION` if you need one.
2. `SET_TRIGGER` with `id`, `pieceName`, `pieceVersion`, `triggerName` and `config`. Add `connectionId` or `reactorConnectionId` when the trigger needs one.
3. `ADD_STEP` for each step, with `id`, `key`, `name`, `pieceName`, `pieceVersion`, `actionName` and `config`. Optional fields include `connectionId`, `reactorConnectionId`, `timeoutSeconds`, `retry` and `skip`.
4. `ADD_EDGE` for each edge, with `id`, `from`, `to` and `port`, and an optional `condition`. The first edge goes `from` the trigger's `id`.
5. `SET_VARIABLE` for each variable, with `id`, `key` and `value`, and an optional `type`: `TEXT`, `NUMBER`, `BOOLEAN`, `JSON` or `SECRET`.
6. `PUBLISH_WORKFLOW` with `publishedAt`.
7. `SET_WORKFLOW_STATUS` with `status: "ENABLED"`. Before the first publish, it fails with `Publish the workflow before enabling it`.

Ask the reactor for block names and versions instead of writing them from memory: the `pieceActions`, `pieceTriggers`, and `blockDescriptor` queries return them. See [Workflow runtime API](10-workflow-runtime-api.md). [Work with documents through `reactor-mcp`](../01-get-started/05-work-with-documents.md) shows how a coding agent creates a document and dispatches actions.

The document doesn't record whether a step is complete. Studio checks the required fields before it publishes, and code that writes the document must check them itself. At run time, a step that misses a required field fails with a `PropsValidationError` that names each field. Studio also writes each field's default value into `config` when it adds a step. Code that adds steps should do the same, with the defaults from `blockDescriptor`.

## Change a published workflow

Edit the draft, then publish again. The runs that start after the publish use the new copy. `REVERT_TO_PUBLISHED` throws the draft away and returns to the published copy. Turning the workflow off stops its trigger. A publish or an off and on also clears a trigger that the `PARK` policy stopped after a failed run.
