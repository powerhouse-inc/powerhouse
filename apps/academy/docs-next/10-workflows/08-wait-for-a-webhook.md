---
title: Receive webhooks in a workflow
description: Start a run when a service calls the workflow's URL, verify the sender with a token or an HMAC signature, answer the request, and pause a run until a second request arrives at its resume URL. Read it when a service calls your workflow over HTTP.
---

# Receive webhooks in a workflow

The core `webhook` trigger starts a run for each HTTP request to the workflow's URL. The core `waitForWebhook` action pauses a run until a request reaches the run's resume URL. A piece's own webhook trigger is in [Add actions and triggers to a piece](06-add-actions-and-triggers.md#write-a-webhook-trigger).

## Set the public URL

The runtime builds webhook URLs from `PUBLIC_URL`. Without it, a URL starts with `http://localhost:<port>`, which a service on the internet can't call. Set `PUBLIC_URL` to the origin of the Switchboard before you hand a URL to a service. See [Turn on workflows](02-turn-on-workflows.md#settings-for-a-deployment).

## Start a run from a webhook

1. Set the workflow's trigger to the core `webhook` trigger.
2. Choose how the request proves its sender, in **Verification**:
   - `none`: the token in the URL is the only check.
   - `token`: the header `x-webhook-token` must equal the secret.
   - `hmac`: the header `x-signature` holds an HMAC of the body.
   - `hmac-prefixed`: the header `x-hub-signature-256` holds `sha256=` and the HMAC.
   - `hmac-timestamped`: the header `stripe-signature` holds `t=...,v1=...`. Requests older than the replay window, 300 seconds by default, are refused.
3. For every scheme except `none`, choose the **Secret**. It is a secret created for this workflow. See [Connections and secrets](07-connections-and-secrets.md).
4. Publish the workflow and turn it on.
5. Get the URL from the `webhookEndpoint` query, and give it to the service:

   ```graphql
   query {
     workflowRuntime {
       webhookEndpoint(workflowId: "<workflow id>") {
         url
         absoluteUrl
         armed
       }
     }
   }
   ```

Don't build the URL yourself. The runtime creates the URL on the first `webhookEndpoint` query, even before the workflow is on, so you can register it early. `armed` is `true` while the workflow is on with a valid webhook trigger. On Switchboard, `absoluteUrl` is always `true`. Without `PUBLIC_URL`, `url` starts with `http://localhost:<port>`.

The run's payload holds `method`, `path`, `headers`, `queryParams` and `body`. Later steps read it as `{{trigger.payload.body.<field>}}`.

The trigger's advanced fields:

| Field | Use |
| --- | --- |
| `methods` | The HTTP method a request must use: `POST`, the default, `GET`, `PUT`, `PATCH`, `DELETE`, or `ANY`. |
| `header`, `algorithm`, `encoding`, `prefix` | Change the header and the HMAC format the scheme reads. |
| `dedupeField`, `dedupeTtlSeconds` | Where the sender puts its event id, such as `header:x-delivery-id` or `body:data.id`. A repeat of the same id within the window, 300 seconds by default, starts no second run. |
| `challengeField` | A field to echo back without a run, for a service that verifies the URL before it sends events. |
| `responseMode` | `async` answers `202` at once. `sync` holds the request until the run answers, and answers `200`. |
| `responseStatus` | The status of an accepted request. |

## Answer the request

With `responseMode: "sync"`, the request waits for the run. The core `stop` action ends the run and answers it, with `responseType` `json`, `raw` or `redirect`, a `status`, `headers` and a body.

When a sync request is refused because the workflow is parked or already running, it gets `409`. When the queue is full, or the firing waited past its deadline, it gets `429`.

## Pause until a second request

The core `waitForWebhook` action answers the held request, then pauses the run until someone calls its resume URL:

1. Add `waitForWebhook` after a `webhook` trigger in `sync` mode.
2. Set its response as for `stop`. The runtime adds the resume URL in the `x-resume-webhook-url` header. For a JSON object body, it also adds a `resumeUrl` field, unless you turn off **Add `resumeUrl` to the body**.
3. Optional: set **Expires after** and **Expiry unit**. Past that time, the run ends.

The caller resumes the run with a `POST` to the resume URL. To wait for the run's next answer, it posts to the resume URL followed by `/sync`. A `GET` on the resume URL never resumes the run: it shows a confirmation page. The step's output is the resuming request's `body`, `headers` and `queryParams`.

The policy's `maxSuspensionDays` bounds every pause. A paused run has the status `WAITING`, and the `waitingRuns` query lists it. The `cancelRun` mutation ends it.
