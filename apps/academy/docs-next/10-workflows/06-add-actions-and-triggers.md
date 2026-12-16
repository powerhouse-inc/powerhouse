---
title: Add actions and triggers to a piece
description: Generate an action or a trigger with `ph generate piece-action` and `ph generate piece-trigger`, write its props, `run` and output, give it a default timeout and retry, read and write documents with `requireReactor`, and choose between a polling and a webhook trigger. Read it when a piece needs a new block.
---

# Add actions and triggers to a piece

An action is a block that a workflow step runs. A trigger is a block that starts a run. Both live in the piece's `lib/` folder and in its `createPiece` call. Generate them, then write their bodies.

## Generate an action

```sh
ph generate piece-action get-record
```

The command writes `pieces/crm/lib/actions/get-record.ts` with `crmGetRecordAction`, then imports it in `pieces/crm/index.ts` and adds it to `actions`. `--piece crm` names the piece. You can leave it out when the project ships one piece.

| Option | Writes |
| --- | --- |
| `--require-reactor read` or `write` | `requireReactor` with that value. Without it, `requireReactor: false`. |
| `--default-timeout-seconds <n>` | `defaultTimeoutSeconds`, the step timeout when the workflow sets none. |
| `--default-max-attempts <n>` | `defaultRetry: { maxAttempts }`, the attempts when the workflow sets no retry. `1` is no retry. |

## Write the action

Fill in `props`, `run` and the description. `httpClient` and the other Activepieces helpers come from `@powerhousedao/pieces-framework/common`:

```ts
// pieces/crm/lib/actions/get-record.ts
import { createAction, Property } from "@powerhousedao/pieces-framework";
import { httpClient, HttpMethod } from "@powerhousedao/pieces-framework/common";
import { crmAuth } from "../auth.js";

export const crmGetRecordAction = createAction({
  auth: crmAuth,
  name: "get-record",
  displayName: "Get Record",
  description: "Reads one record by id",
  requireReactor: false,
  props: {
    recordId: Property.ShortText({ displayName: "Record id", required: true }),
  },
  outputSchema: {
    fields: [
      { key: "id", label: "Id" },
      { key: "name", label: "Name" },
    ],
  },
  async run(context) {
    const { baseUrl, apiKey } = context.auth.props;
    const response = await httpClient.sendRequest<{ id: string; name: string }>({
      method: HttpMethod.GET,
      url: `${baseUrl}/records/${encodeURIComponent(context.propsValue.recordId)}`,
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    return response.body;
  },
});
```

- `name` is the `actionName` that saved workflows hold. Don't rename it after you publish the piece.
- `props` is the step's form in Workflow Studio. A required prop left empty keeps the workflow from being published.
- The value `run` returns is the step's output. `outputSchema` lists its fields, so later steps can pick them before the step has run.
- An optional `test`, with the signature of `run`, replaces `run` when someone clicks **Test step**. Use it to preview a side effect instead of making it.
- `defaultTimeoutSeconds` and `defaultRetry` apply to a step that sets no timeout or retry. `defaultRetry` takes `maxAttempts`, and optional `backoff` (`"FIXED"` or `"EXPONENTIAL"`), `initialDelaySeconds`, `maxDelaySeconds` and `retryOn`. Without delays, it waits 5 seconds and doubles, up to 300.

## Read and write documents

An action that declares `requireReactor` gets `context.reactor`. `"read"` gives the reads of the reactor client, such as `get`, `find`, `getOperations`, the relationship queries, `getDocumentModelModule`, `drives.getNode` and `drives.listNodes`, and `query`, which runs a GraphQL query on a subgraph of the Switchboard. `"write"` adds `write`: `create`, `createEmpty`, `execute`, `deleteDocument`, `drives.addFile` and `drives.addFolder`. A step that uses the action needs a reactor connection, and its calls act as the run's user. See [Use the reactor piece](04-use-the-reactor-piece.md).

Build actions with your model's action creators. This example assumes an `Invoice` model with a `SET_STATUS` operation:

```ts
// pieces/crm/lib/actions/sync-status.ts
import {
  assertActionsApplied,
  createAction,
  Property,
} from "@powerhousedao/pieces-framework";
import { Invoice } from "../../../../document-models/invoice/index.js";
import { crmAuth } from "../auth.js";

export const crmSyncStatusAction = createAction({
  auth: crmAuth,
  name: "sync-status",
  displayName: "Sync Status",
  description: "Copies a status onto an invoice document",
  requireReactor: "write",
  props: {
    documentId: Property.ShortText({ displayName: "Invoice", required: true }),
    status: Property.ShortText({ displayName: "Status", required: true }),
  },
  async run(context) {
    const action = Invoice.actions.setStatus({ status: context.propsValue.status });
    const handle = await context.reactor.write.execute(
      context.propsValue.documentId,
      "main",
      [action],
    );
    const receipt = await handle.readable;
    assertActionsApplied(receipt.job, [action]);
    return { documentId: handle.documentId };
  },
});
```

`write.execute` answers once Switchboard accepts the job. `handle.readable` waits until reads see the change, and `handle.document()` reads the document back. A reducer error doesn't throw. `assertActionsApplied` throws for it. The other errors of `context.reactor` cross the worker as a `name`: compare `error.name` with the exported `ReactorAccessDeniedError`, `ReactorJobFailedError`, `ReactorActionsFailedError`, `ReactorJobPendingError`, `ReactorRequestClosedError` and `DocumentModelUnavailableError`.

The error that `assertActionsApplied` throws has `rejected`, the outcome of each action its reducer rejected. A write the run's user may not make throws `ReactorAccessDeniedError` instead. To go on after an error the model declares, test the outcomes with the error's `is()`. Here `InvoicePaid` is an error that `SET_STATUS` declares:

```ts
// pieces/crm/lib/actions/sync-status.ts, the lines that change
import {
  assertActionsApplied,
  type ReactorActionsFailedError,
} from "@powerhousedao/pieces-framework";
import { InvoicePaid } from "../../../../document-models/invoice/v1/errors.js";

// In `run`, around the call of `assertActionsApplied`
let skipped = false;
try {
  assertActionsApplied(receipt.job, [action]);
} catch (error) {
  const { rejected } = error as ReactorActionsFailedError;
  if (!rejected.some(InvoicePaid.is)) throw error;
  skipped = true;
}
```

Then return `{ documentId: handle.documentId, skipped }`.

On a base-reducer 3 document, the default for documents a reactor creates, an outcome carries only the error's `message`, so `is()` returns `false` and the step fails. To skip such a document, read it with `context.reactor.get` and check its state before the write. See [Operation errors](../02-document-models/05-operation-errors.md).

## Generate a trigger

```sh
ph generate piece-trigger new-record --strategy polling
```

The command writes `pieces/crm/lib/triggers/new-record.ts` with `crmNewRecordTrigger`, and adds it to `triggers`. It takes `--piece` and `--require-reactor` as `piece-action` does. `--strategy` is `polling`, the default, or `webhook`.

Each item that a trigger's `run` returns starts one run, with the item as `trigger.payload`. An empty array starts none. `sampleData` is the payload Studio shows before the trigger has fired. Studio calls the optional `test` hook to fetch a real sample.

## Write a polling trigger

The scaffold uses the Activepieces `pollingHelper`. Write `items` in the `polling` object. With `DedupeStrategy.TIMEBASED`, it returns `{ epochMilliSeconds, data }` for each item newer than `lastFetchEpochMS`. The helper keeps the cursor in `context.store`, which is separate for each workflow.

Switchboard polls every 60 seconds, and never more often than once a second. To change the default, call `context.setSchedule({ intervalMs })` in `onEnable`. A workflow author overrides both with `pollEverySeconds` in the trigger's config.

## Write a webhook trigger

In `onEnable`, register `context.webhookUrl` with the service. In `onDisable`, remove the registration. Switchboard calls `run` with `context.payload` (`body`, `headers` and `queryParams`) for each request, and every 15 minutes without a payload. Without a payload, ask the service what changed, as a poll does. Without `PUBLIC_URL`, `context.webhookUrl` starts with `http://localhost:<port>`, which a service on the internet can't call. See [Turn on workflows](02-turn-on-workflows.md#settings-for-a-deployment).

To renew a registration that expires, declare `renewConfiguration: { strategy: WebhookRenewStrategy.CRON, cronExpression }` and extend it in `onRenew`. Switchboard runs `onRenew` on that cron, in UTC.

An item with a `_dedupe_key` string starts no run when an item with the same key arrived in the last 30 seconds. Triggers of the strategies `APP_WEBHOOK` and `MANUAL` don't run in Switchboard. For a manual start, use the core `manual` trigger.
