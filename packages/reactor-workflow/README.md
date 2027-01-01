# @powerhousedao/reactor-workflow

The workflow engine that runs on a reactor. It owns the runtime that turns a
`powerhouse/workflow` document into runs — triggers, the run journal, managed
secrets, connections — and, beneath it, the machinery that runs an Activepieces
piece in a child process.

The document models, their editors and Workflow Studio live in
[`@powerhousedao/workflow`](../workflow); the GraphQL subgraph that serves this
runtime lives in [`apps/switchboard`](../../apps/switchboard), the host that
composes the runtime.

## The seam

```
src/pieces/    loader, descriptor, worker pool, egress, executor, expressions
src/reactor/   trigger supervisor, coordinator, run journal, secret store, ports
```

`src/pieces` runs a piece. It knows nothing about reactors, documents or
Powerhouse packages: give it a piece name, a config and a connection value and
it returns an output. The boundary is enforced by lint — nothing under
`src/pieces` may import `src/reactor`, nor any `@powerhousedao/*` package other
than `@powerhousedao/pieces-framework`, whose contract it implements — so the
piece layer stays something you can reason about on its own.

`src/reactor` is everything that only makes sense on a reactor: which workflow a
trigger belongs to, where a run is journaled, whose credentials a step may
resolve. It depends on the piece layer, never the other way round.

## What comes from the piece framework

The contract this engine implements is declared once, in
[`@powerhousedao/pieces-framework`](../pieces-framework), and taken from there
rather than restated here.

- The **types**. `ApAction`, `ApTrigger`, `ApPiece` and `ApProperty` derive from
  `ActionBase`, `TriggerBase`, `PieceBase` and the property schemas; the
  contexts from `Store`, `ServerContext`, `FilesService`, `ConnectionsManager`,
  `FlowsContext`, `RunContext`, `TriggerHookContext` and `SetScheduleRequest`;
  the connection shapes from `AppConnectionType` and `AppConnectionValue`.
  `PackagePiece`, `RequireReactor`, `ReactorClient`, `ReactorReadClient`, the
  reactor error names and `DEDUPE_KEY_PROPERTY` are the framework's own
  Powerhouse half.
- The **enums stay strings here**. A piece bundle inlines its own copy of the
  framework, so a `PropertyType` or `TriggerStrategy` read off one shares no
  identity with ours. Every such value is compared as a string; nothing in
  `src/pieces` uses `instanceof` or enum identity across that boundary.
- **Prop coercion**, from `@powerhousedao/pieces-framework/host`, which carries
  the Activepieces engine's own property processors. `context/normalize.ts`
  dispatches to them; only file props stay ours, because attachment and
  `apfile://` refs, the size ceiling and a host-injected fetcher have no
  upstream equivalent. An `ApFile` a processor builds is flattened to a plain
  object at that boundary: a class instance does not survive the worker IPC.
  Its `base64` is computed on first read, as upstream's getter is, so a piece
  that only reads `data` holds one copy of the file. A `streaming: true` FILE
  prop gets upstream's `ApStreamingFile` instead: `{ filename, extension,
size, body }`, with `body` read from the staged file or the network.
- **Prop validation**, from the same place. Before an action's `run()` or any
  trigger hook but `onDisable`, a prop left unset takes its `defaultValue` and
  the coerced values go through the engine's `validateProperty`. A failure is
  a `PropsValidationError` naming each field, as in
  `Title (title): Expected string, received: undefined`; the step fails and
  piece code never runs. Two departures: a JSON or OBJECT prop whose text does
  not parse reaches the piece as that text, as coercion already hands it on;
  and every declared prop is checked, so a required one absent from the input
  fails, where upstream's processor checks only the keys it was given.
  A DYNAMIC prop's children are checked in the host, before the worker is
  asked: the editor writes them as the step's `propertySettings[].schema`
  in the SET_STEP_CONFIG (or SET_TRIGGER) of the edit they belong to, and
  the run reads them from the published step. A value that is not an
  object, or lacks a required child, fails the step (or parks the trigger)
  naming each missing field. Nothing stores whether a step is complete: the
  editor computes it where it shows it, and gates Publish on it.
- **The SSRF table**, likewise from `./host`. `worker/egress.ts` classifies an
  address with `ssrfIpClassifier.isBlockedIp`; the connect-time socket and DNS
  hooks, the per-request policy and the allow-lists are ours. The one range the
  classifier reads as unicast and we still refuse is the deprecated
  IPv4-compatible `::/96` block, which carries the metadata endpoint.
- **Error formatting**, again from `./host`. A thrown piece error passes through
  `formatPieceError` before redaction, so the HTTP status, request, response and
  the text of an HTML error page reach the run journal. Redaction runs last,
  over the formatter's output as well.

## Placement: one reactor runs workflows

**Workflow execution is a singleton pinned to one reactor.** The engine forks
child processes, so no browser reactor can compose it; the hazard a guard is
needed for is two Node replicas over one run journal. It is not theoretical:
opening the journal fails every RUNNING run that is not in **this** process's
in-flight set, and starting the runtime admits every PENDING one — so a second
replica booting fails the first one's live runs, runs its queued ones a second
time, and then both arm every trigger and both poll it.

The guard is a durable claim on the journal's own database
(`reactor/singleton-lease.ts`, one row in `workflow_singleton`), taken by the host
**before** the runtime is built, and refused by name when another live process
holds it (`WorkflowSingletonConflictError`). The
`trigger_state.lease_owner` / `lease_expires_at` columns stay in the schema,
always null and unread: they were per trigger, the wrong granularity, since
the sweeps and the supervisor are per process.

- The lease is valid for 60s and renewed every 20s from the moment it is
  claimed, so a slow compose cannot outlast it. A compose that fails after the
  claim releases it, and so does `stop()`, so the next boot owns workflows
  immediately instead of waiting out the TTL.
- An **expired** lease is taken over: a killed process does not lock workflows
  out until a human intervenes. A claim under the holder's own owner name may
  take it over earlier, once the holder's heartbeat has been silent for two
  renewal periods (40s), but never from a holder that is still renewing: the
  new process opening the journal would fail the old one's live runs.
- Each claim records a random **instance** token, never configured. Heartbeat
  and release match on owner and instance, so during a rolling deploy under
  one stable owner name the old process can neither renew nor delete the new
  process's lease.
- A heartbeat that finds the lease held by another claim logs an **error**
  naming the holder, stops renewing and calls `onLost`. The host shuts the
  runtime down: no trigger, webhook or manual run starts after that, and the
  host reports its triggers unavailable. It does not re-claim; workflows come
  back on the next boot, since re-arming needs a fresh compose.
- A firing the shutdown refuses, whether queued for its concurrency slot or
  still on its way in, is recorded once. Every trigger firing (an operation, a
  piece trigger's items, a schedule slot, a webhook delivery) is journaled as a
  PENDING run with its payload before it fires. If its source will not deliver
  it again, the refusal leaves that run PENDING, and the next owner starts it;
  a manual fire's caller hears the refusal, so its run is failed. If it will (a sync
  webhook answered 503 for the sender to retry, or piece items whose cursor the
  stopped trigger put back), the run is cancelled as redelivered. A firing
  refused before its run was written is left to its source: the operation is
  replayed, the sender retries, the schedule slot stays due, the trigger's
  cursor is put back or never moved. A close-out write that fails leaves the
  run PENDING, and the next owner starts it. Without a
  working journal a firing that still runs is unrecorded, and its refusal is
  logged as an error.
- A renewal that fails or hangs is retried every 5s. A holder that has gone
  30s without a renewal it knows landed reports itself lost
  (`reason: "unrenewable"`), before a stale same-owner claim (40s) or expiry
  (60s) could take the lease: journal writes are best-effort, so it would
  otherwise keep running workflows beside the next owner. Switchboard then
  goes down through its fatal shutdown, since nobody else runs workflows,
  and the restarted process re-claims; an embedded host without one stays
  without workflows and logs that a restart is needed.
- Over a journal no other process can open (embedded PGlite) nothing can take
  the lease, so the holder never fences itself; a stalled renewal is logged.
- Nothing fences the journal itself: writes do not check the lease, so a
  process keeps writing until it notices the loss.
- **A refused claim does not take the API down.** The host boots WITHOUT the
  workflow runtime and warns, naming the current owner: no trigger fires here
  and the workflow GraphQL face is absent, while inspection, GraphQL, sync, MCP
  and every drive serve normally. The one thing this process must not do is run
  workflows against a journal a live process owns; aborting the whole boot over
  it turned "not allowed to run one component" into an outage — and, with a
  random owner name, into a crash loop for the TTL after every unclean kill.
  The host retries the claim every 20s and starts workflows once it succeeds,
  so a rolling deploy whose slots have different owner names does not end
  with nobody running them. This is only for a host that never composed: one
  that lost the lease after composing stays without workflows until restart.
- **The default owner is stable**: `<hostname>/<fingerprint of the journal's
storage location>`. So one deployment slot restarting re-claims its OWN lease
  once the killed process's heartbeat is stale (40s) rather than waiting out
  the whole TTL. A genuine second replica still differs
  by hostname or by the journal it points at. The storage location is hashed,
  never printed: it can be a Postgres URL with credentials, and the owner name
  goes into a database row and every log line about the lease. The case a stable
  name cannot separate is two processes on ONE host over ONE journal, which is a
  misconfiguration those two already share — and it is not silent: the loser's
  heartbeat finds the lease taken and says so by name.
- `PH_WORKFLOWS_SINGLETON_OWNER` is still the operator's contract and overrides
  the derived name. Set it per deployment slot when the hostname is not stable
  (a fresh container id each deploy) or when two slots share a journal on
  purpose.

## How the host composes it

The engine names no host type. `WorkflowRuntimeHostDeps` (`src/reactor/host.ts`)
is what the runtime reads — a relational db, a reactor client, the read and
write checks, and optionally the HTTP scope its webhook endpoints live under.
`createWorkflowRuntime(deps)` returns a configured runtime; nothing here
constructs one by itself.

Switchboard is that host (`apps/switchboard/src/workflow-runtime.mts`). It
resolves the `workflows` flag, builds the runtime from what `startAPI` hands
back, and owns the GraphQL face in `apps/switchboard/src/workflow/`, registered
live with the GraphQL manager the way a package subgraph is. reactor-api knows
nothing about workflows.

Document operations reach the runtime through a **read model**, not a
processor: `WorkflowTriggersReadModel` (`WORKFLOW_TRIGGERS_READ_MODEL`) is
registered on the reactor's read-model coordinator at the
`WORKFLOW_TRIGGERS_READ_MODEL_STAGE` (`post_ready`) stage, and its
`indexOperations` is `runtime.onOperations`. The durable cursor `BaseReadModel`
gives it means an operation written while the runtime is down catches up on the
next boot instead of vanishing; a fresh registration starts at head, so history
is never replayed. `onOperations` journals a matched fire before it returns, so
the cursor never passes an event that is not yet durable.

**A fire that crashes the reactor is bounded.** The durable cursor is what
makes an operation written while the runtime was down catch up — and it is also
what re-delivers, on every boot, an operation whose fire takes the process down
before anything is journaled (the EPIPE boot loop). So the dedupe row counts
**deliveries**, committed before the risky work, which is the only way a crash
that leaves nothing behind can be counted at all:

- A delivery whose claim already holds a run id is an ordinary duplicate and is
  suppressed, as before. So is one whose key fired with no run linked — run
  without a journal row, its run erased, or written before claims existed —
  which holds the `FIRED_WITHOUT_RUN_ID` marker rather than NULL.
- A delivery whose claim holds **no** run id is retried: the previous attempt
  died before it journaled anything, and losing a legitimate trigger to a
  transient store failure would be worse than the loop.
- Past `FIRE_CRASH_BUDGET` (3) such deliveries the fire is **abandoned**, with
  a FAILED run naming the loop — visible, and rerunnable once the cause is
  fixed, instead of a reactor that crashes on every boot and says nothing. The
  FAILED run is linked to the key, so later deliveries are duplicates.

The **count** and the **claim** are deliberately different writes. Counting is
its own committed transaction, because a delivery that leaves nothing behind
has to be countable. Claiming is `run_id`, set under a `WHERE run_id IS NULL`
guard in the SAME transaction as the run row: the guard takes the row's lock,
so of two concurrent deliveries of one operation the second blocks until the
first commits and then matches no row — exactly one delivery fires, and a crash
in between rolls the claim back with the run it failed to journal. Were the
bump to ride along inside the claim transaction, a run insert that takes the
process down would roll the count back too and the budget could never reach its
limit.

Log writes on the piece-log and run-failure paths are truncated before the
write (`MAX_LOG_LINE_CHARS`): a piece error carrying an HTML error page is a
multi-megabyte write to a pipe that may be blocked, and bounding the write is
cheaper than handling the throw.

A workflow document's `DELETE_DOCUMENT` disarms it as disabling does: its
deliveries stop once the operation is indexed, a piece trigger's `onDisable`
runs, and then its trigger row, its FLOW `ctx.store` partition, its webhook
token and its dedupe keys are deleted. A restart finds nothing to re-arm. Its
`PURGE_DOCUMENT` marker does the same whether or not the deletion was seen, and
also drops the trigger-test store partitions; the read model awaits it, so a
failure holds the cursor below the marker.

A document's purge (`PURGE_DOCUMENT`) deletes every run that carried it: the
runs `run_document` ties to it, the runs whose trigger payload names it as
`documentId`, `driveId` or `parentId`, the test runs whose sample (a step's
`output`, a payload or a list of them) names it the same way, a purged
workflow's own runs (`run.workflow_id`, test runs included), and every rerun
of those, transitively. Their
`step_execution` and `run_document` rows go with them; a `trigger_dedupe` row
they claimed keeps its key, with `run_id` set to the `FIRED_WITHOUT_RUN_ID`
marker so a redelivery is still a duplicate. A run erased while it is
still executing journals nothing more from this process. The read model's
fence is `"skip"`: the journal lives on the relational handle, not the
reactor's, so a run the purge races can still be written after the marker was
applied; a rescan from just below the marker repairs it.

Not erased, because nothing ties it to a document: another workflow's
`trigger_state.store_state` (vestigial, but an unmigrated legacy blob may
remain), `trigger_dedupe.dedupe_key` (an operation key, which can embed a
document id) and `piece_store.value` (whatever a piece stored), and a test
run's step output that names the id anywhere but those payload fields.

`runsPage` pages newest first on when a run was journaled (`enqueued_at`),
which starting a PENDING run leaves alone, so a run keeps its place between
pages. `startedAt` is when it began executing.

The webhook endpoints are registered under the `@powerhousedao/workflow`
namespace, which this package exports as `WORKFLOW_PACKAGE_NAME`.

## The worker entry

A piece runs in a forked node child, never in the reactor's process. The
transport finds that child's code by walking up to this package's own
`package.json` and reading `dist/worker-entry.js`, so `pnpm build` must have run
before anything executes a piece — including the suites here.

Children come from one warm pool (`worker/pool.ts`, ADR 0007). Every piece
request leases an idle child, preferring one that has the piece loaded, and
returns it when it settles: a step, a trigger hook, an editor's options or
describe. A run holds no child between steps. Trigger hooks have children of
their own, so a burst of runs can't delay a poll, and so does the editor (one
child, which exits when idle). A child is retired when it
dies or times out, past 80% of
its heap budget, after `PH_WORKFLOWS_WORKER_MAX_REQUESTS` requests, or after a
minute idle above `PH_WORKFLOWS_WORKER_MIN`.

Piece code is trusted: what a piece keeps in module state carries over to the
next request its child serves, whichever workflow sent it.

Certificate checks stay on in every child (`worker/tls-guard.ts`). Pieces
bundled with an old pieces-common set `NODE_TLS_REJECT_UNAUTHORIZED=0` before
every request, which would switch verification off process-wide; the guard
gives every `tls.connect` an explicit `rejectUnauthorized: true` unless the
caller explicitly asks for `false`, so fetch, https and the HTTP clients
pieces bundle all verify. The worker still reports a request that set the
variable (`tlsPoisoned`), but no longer retires the child for it.

That entry is `src/worker/entry.ts`: the piece worker from `src/pieces`, plus
`ctx.reactor` (`src/worker/reactor.ts`), which needs `@powerhousedao/reactor`
and so lives outside the piece layer. For an action, trigger or option resolver
that declares `requireReactor`, the host serves one `ReactorHostServer` per
request over the child's IPC channel, as `{ type: "reactor-rpc", requestId,
message }`; the worker builds a reactor RPC proxy per request and closes it when
the request settles. The boot document models reach the child on fork as
`{ type: "model-manifest", entries }`. A type the host loaded later is looked
up with a `model-entries` host call the first time a piece asks for it. Either
way the model is imported on first use.

`ctx.reactor.query` reads a registered GraphQL subgraph. Check `errors` before
using `data`, even when the response contains both. For a declared model index,
`await ctx.reactor.queryIndex(handle, options)` requires a complete, strict
page. A failed or partial lookup throws, so a piece can use an empty page to
decide whether to create a record. A page with another result has a `next()`
method that repeats the original read under the step's deadline.

Both calls run through the host's optional `queryIndex` dependency. Switchboard
uses the GraphQL manager's workflow route and the verified run user's address
and app key. With enforcement on, a run without that user gets no access.
With enforcement explicitly off, a recorded host-initiated run may use the host
identity or an admitted anonymous context. An expired session or lost user
cannot switch to the host identity. A piece needs neither a URL nor a bearer.

## Blocks

A step names its block the way Activepieces does, with three fields:
`pieceName`, `pieceVersion` and `actionName`. The trigger has `pieceName`,
`pieceVersion` and `triggerName`. `pieceVersion` is always an exact semver; the
workflow model refuses anything else. A block's identity is the piece and the
name (`blockKey` in `@powerhousedao/pieces-framework/block-type`), so the same
action at another version is the same block.

### The core piece

The engine's own blocks are the built-in piece `@powerhousedao/piece-core`, in
`src/pieces/core/`. Its actions are `branch`, `router`, `loop` ("Loop on
items"), `assert`, `delay`,
`approval` ("Request approval"), `stop` ("Stop run") and `waitForWebhook`
("Respond and wait for webhook"); its triggers are
`manual`, `schedule` and `webhook`. It is written with `createPiece`,
`createAction` and `createTrigger`, and its version is this package's version.

- The runtime registers it itself (`src/pieces/builtin.ts`); it is always
  installed and never comes from a package list.
- It is host-bound, like `@powerhousedao/piece-reactor`: it always runs the
  installed copy.
- It is this package's own code, so it is described and run in the reactor
  process, not in the worker. Its descriptor comes from the same
  `buildDescriptor` as any piece, which also reads its output ports and form
  hints (`showWhen`, `emptyChoice`, the trigger's `display: "schedule"`).
- `branch` and `assert` run through `ActivepiecesBlockExecutor` like any piece
  action, with the same resolution and journaling. `branch` leaves on `true`
  or `false` by its result.
- `router` is Activepieces' Router, first match wins. Its `branches` prop is a
  list; each item has an optional `name` and one condition of the same shape
  and semantics as `branch` (`left`, `operator`, `right`, `caseSensitive`).
  Its ports follow its config: `branch_1` … `branch_N`, then `otherwise` when
  no branch holds, and `error` (`stepPorts` and `routerPorts` in
  `@powerhousedao/pieces-framework/workflow`; the editor labels them with the
  branch names, else "Branch N", and "Otherwise"). It outputs
  `{ branch, index }`: the matched branch's name and 1-based index, both
  `null` for `otherwise`. Every branch resolves before any is tested, so a
  missing reference fails the step unless that branch's operator is an
  existence test. An operand of the wrong type fails it naming the branch.
- `loop` is Activepieces' Loop on Items. Its `items` must resolve to a list;
  anything else fails the step. Its ports are `next`, `each` and `error`. Its
  body is every step reachable from its `each` edges, and must be closed: a
  body step reached from outside the body, or a body step with an edge back
  to the loop, fails the run before any step runs, naming the step. The
  coordinator runs the body once per item, in order,
  each iteration from fresh records and edge decisions; body steps read
  `{{steps.<loop>.output.item}}` and `.index` (from 1). Then the loop takes
  `next` with the output `{ item, index, count, iterations }`, where
  `iterations` is `[{ index, item, steps: { <key>: output } }]`, kept while
  the row stays under 240 KiB of UTF-8 (`iterationsTruncated` past it), and
  `item` and `index` are the last item's. The row is redacted with every body
  step's connection secrets too. Zero items skip the body. After the loop each
  body step's scope entry and record are its last iteration's. A body step
  failing with no `error` edge fails the loop and the run. Loops nest. A
  step that waits inside a body fails the run: `Step "<key>" cannot wait
  inside a loop yet`. A core wait, or Call Flow with Wait for Response, is
  refused before it runs; any other piece that pauses is refused after it
  ran, so its side effects stand.
- `delay` ("Delay for" an amount and unit, or "Delay until" a date) suspends
  the run on a `DELAY` waitpoint and outputs `{ resumedAt }`; a time already
  past does not wait. `approval` suspends it on a WEBHOOK waitpoint of kind
  `approval` (title, Markdown details rendered when the run pauses, labels,
  when a reason is required, approver DIDs, an optional expiry) and outputs
  `{ approved, reason, decidedBy, decidedAt }` from the editor's decision
  (`decidedAt` is when it was decided, not when the run resumed). It
  gets no resume URL: a waiting step stops the leg, so no later step could send
  one. To email a link, use Activepieces' approval pieces (Gmail's "Request
  approval in email", or Create Approval Links then Wait for Approval). Both
  throw in a single-step test, and both leave on `next`.
- `stop` ends the run `SUCCEEDED` without running the steps after it, through
  the same path as `ctx.run.stop`. Its optional response (`responseType`
  `json`, `raw` or `redirect`; `status`, `headers`, `body`, `text`,
  `redirectUrl`) answers a held request; with none set it answers 200 with
  `{}`, as `run.stop()` does. Its only port is `error`, so the editor offers
  no step after it.
- `waitForWebhook` is Activepieces' "Respond and Wait for Next Webhook": it
  suspends the run on a WEBHOOK waitpoint of kind `webhook` whose
  `responseToSend` is the configured response (the same props as `stop`)
  with the resume URL in the `x-resume-webhook-url` header and, for a JSON
  object body unless `includeResumeUrl` is off, in a `resumeUrl` field. The
  URL is the plain resume URL; a caller appends `/sync` to hold for the run's
  answer. It outputs `{ resumeUrl }` while waiting and the resuming request's
  `{ body, headers, queryParams }` after. `expiresAfter` and `expiresUnit`
  end the run if nobody calls in time. It needs the host's
  `waitpointBaseUrl`, throws in a single-step test, and leaves on `next`.
- The triggers are fed by the host: `reactor/schedule.ts`, `reactor/webhook.ts`
  and the `fire` mutation. Their hooks are never called.
- `manual` takes optional `inputs`, shaped after Activepieces' web form
  fields: per field a payload key (`name`), `displayName`, `type` (`text`,
  `text_area`, `number`, `toggle`, `date`, `dropdown`, `json`), `required`,
  `defaultValue` and `description`. A dropdown's `options` is one per line,
  either a bare value or `Label = value` (split at the first `=` with a space
  on each side); the Run form shows the label and the payload carries the
  value, which is what the fire checks. Its `defaultValue` is a value, or an
  option's label. A caller's
  `fire` checks its payload against the published trigger's inputs
  (`coerceManualPayload` in `@powerhousedao/pieces-framework/workflow`):
  defaults fill missing fields, values are coerced (`"42"` to 42, `"true"` to
  true, a date to ISO 8601), keys no field declares pass through, and a
  missing required field or a bad value refuses the fire with a
  `ManualPayloadError` naming each field, before any run row. Reruns and
  other trigger kinds are not checked. The inputs also type
  `{{trigger.payload.<name>}}` in the expression picker.

## Block resolution

One policy (`reactor/block-resolver.ts`) resolves every block, for steps,
trigger arming, design-time descriptors, output trees, connection checks and
step tests. A block whose version is not an exact semver resolves to `missing`.

1. **Candidates.** The installed package piece (`local`). For a name outside
   `@activepieces/`, the configured registry's `GET /pieces/<name>/versions`
   (`registry`); npm's packument is read only when there is no registry or it
   answers 404 (`npm`), so a name the registry owns never comes from npm. For
   `@activepieces/*`, the npm packument (`activepieces`: fetched from their
   CDN, then npm). Listings are cached for five minutes; a source that does not
   answer within two seconds contributes nothing.
2. **Exact** wins, `local` first on a tie, then `registry`, `activepieces`,
   `npm`.
3. **Otherwise the closest** (`rankClosestVersions`): the highest of the same
   major (the same minor for `0.x`) at or above the pin is `compatible`;
   anything else is `fallback`.
   A candidate without the block's action or trigger is skipped for the next
   in the same order (`Skipped 0.1.0: it has no action "send_request"` in the
   note). At most five candidates are described per resolution.
4. **Host-bound pieces** (`@powerhousedao/piece-core`,
   `@powerhousedao/piece-reactor`) always run the installed copy, with match
   `installed`. Both ship with this runtime's packages and version with it;
   `piece-reactor` reaches the reactor through `requireReactor` like any
   other piece.
5. **Missing** is the only failure: no source has the piece, or none of the
   candidates described has an action or trigger of that name.

A version mismatch never blocks. The resolution is journaled on the step
(`piece_version`, `piece_source`, `version_match`, `version_note`) and on the
trigger state; a run's `warnings` counts its `fallback` steps and its edges on
ports their source never takes. `blockResolutions(workflowId)` reports the
resolution for every draft block before anything runs. The bundle is
fetched from the chosen source only, and cached under `<cache>/<source>/`.

## Execution order

The coordinator (`pieces/engine/coordinator.ts`) runs one step at a time. It
passes over the `steps` array in order until a pass changes nothing:

- **Edges are decided by their source.** The trigger's edges are decided when
  the run starts, on its `next` port. A step's edges are all decided once the
  step runs or is skipped. An edge is taken when its port is the one the step
  took and its condition, if any, holds.
- **A step waits for every inbound edge.** Once all are decided, the step runs
  if any of them was taken, and is skipped otherwise. A join is an OR.
- **Siblings run in array order.** Two steps that become ready in the same pass
  run in the order the `steps` array lists them, whatever their ports. A step
  listed before the step that feeds it waits for the next pass.
- **Entries.** A step with no inbound edges runs only when the workflow has no
  trigger. With a trigger, it never runs.
- **Never reached.** A step in a cycle, or fed by an edge from a step that does
  not exist, is skipped when the run ends. So is every step not yet reached
  when a step fails with no `error` edge taken.
- **Loop bodies.** The steps a loop's `each` edges reach are left out of the
  outer passes. The loop step walks them by the same rules once per item,
  then decides its own edges on `next`. Each iteration journals its body
  steps under the path `<loop>[<i>]/<step>` (nested loops concatenate,
  `i` from 1); once a top-level loop ends, the loop's row, then each body
  step's last-iteration row under its own id, follow (`step_execution` is
  unique per `(run_id, step_path)`). Run detail reads the first 1000
  iteration rows and the total; run listings read none. Resume carry reads
  only the rows under a step's own id; a resume carries a finished loop
  with its body.
- **Loop reruns.** A rerun runs every loop again, and replays its
  iterations step by step from the rows under their paths. An iteration
  replays only while its item, as the loop row journaled it, is unchanged;
  a body step replays by the same rules as a top-level one (same key and
  hash, SUCCEEDED or REPLAYED, a read re-runs). The loop row's config hash
  covers its body's steps and edges, so a rewired body, or a loop row
  truncated past the payload cap, runs every iteration again.

Which port a step takes changes which steps run, never the order steps are
reached in. The studio's step outline (`stepOutline` in the workflow editor)
lists steps in this order.

## The workflow policy

A workflow document carries a `policy` block, and every field in it was schema
and editor only until W3.3: nothing read `concurrency`, `runTimeoutSeconds`,
`defaultRetry` or `onFailure`, so an author who set them got no behaviour and
no warning. They are enforced now, and the fields that are **not** are marked
`NOT YET ENFORCED` in the document model's own SDL rather than left to look
live. `reactor/policy.ts` resolves the block. A definition with **no** policy
at all enforces nothing, but only hand-built definitions lack one: `policy` is
non-null in the workflow model since v1, so every workflow document, old or
new, carries one.

| Field                           | Where                          | Behaviour                                                                                                                                                                                                                       |
| ------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `concurrency`                   | `reactor/run-gate.ts`          | SINGLETON drops a firing while a run is active; QUEUE serialises; PARALLEL runs concurrently                                                                                                                                    |
| `maxParallelRuns`               | `reactor/run-gate.ts`          | Bounds PARALLEL; null is unbounded. SINGLETON and QUEUE are 1 by definition                                                                                                                                                     |
| `runTimeoutSeconds`             | `pieces/engine/coordinator.ts` | A run deadline from FIRING time, checked between steps and bounding every retry wait; expiry ends the run CANCELLED                                                                                                             |
| `defaultRetry`, step `retry`    | `pieces/engine/retry.ts`       | Attempts, backoff, delays and `retryOn`; attempts land on the step's journal row                                                                                                                                                |
| `onFailure`                     | `reactor/service.ts`           | On a trigger's failed run: PARK parks the trigger; NOTIFY logs at error level; IGNORE does nothing. A failed manual run or rerun changes nothing                                                                                |
| `maxSuspensionDays`             | `reactor/waitpoint-poller.ts`  | A WEBHOOK waitpoint expires this long after it was created (sooner if its block says so); expiry of the one the run waits on ends the run CANCELLED with `WaitpointExpired`. A `DELAY` longer than this is refused when created |
| `retainRunsDays`                | —                              | **Not enforced** per workflow; `PH_WORKFLOWS_RUN_RETENTION_DAYS` is the journal-wide control                                                                                                                                    |
| `journalAsDocument`             | —                              | **Not enforced**: the journal is relational, and there is no run document model                                                                                                                                                 |
| step `idempotencyKeyExpression` | —                              | **Not enforced**: a fire dedupes on its trigger operation or a trigger item's `_dedupe_key`                                                                                                                                     |

**Enforcing the policy changes every deployed workflow.** The model's initial
values are `concurrency: QUEUE`, `onFailure: PARK` and
`runTimeoutSeconds: 3600`, and documents written before enforcement carry them
too. Unless an author changed them, a workflow now:

1. **Serialises its runs** (QUEUE): a firing waits while a run of the same
   workflow executes.
2. **Parks its trigger on the first terminal failure of a run it fired**
   (PARK; a failed manual run or rerun does not count): the trigger
   stops firing until the workflow is re-published or re-enabled.
3. **Has a one-hour run deadline counted from firing** (3600s): queue wait
   included; past it the run ends CANCELLED, before its next step.
4. **Cancels firings past 100 waiters** (`PH_WORKFLOWS_MAX_QUEUED_FIRINGS`):
   an overflowing firing is journaled CANCELLED instead of run.

That is what the fields have said since the first schema; what changed is that
they are true.

- **Every run is admitted twice**: by its workflow's own `concurrency`, then
  across workflows (`reactor/run-dispatcher.ts`). The second admits at most
  `PH_WORKFLOWS_RUNS_IN_FLIGHT` runs at once, and none while the main thread's
  event-loop utilization is above `PH_WORKFLOWS_ADMIT_MAX_ELU`: that thread
  caps throughput, so a run admitted past it only adds latency. One run is
  always admitted when none is running. A run waiting at either gate stays
  PENDING, a manual fire included, so a crash leaves it for the next boot.
- **The next boot starts what a stopped reactor journaled.** Its PENDING runs
  are admitted when the runtime starts, oldest first, through both gates. A
  run admitted at `FIRE_CRASH_BUDGET` (3) boots without ever starting is
  failed instead, so a fire that takes the reactor down is not replayed
  forever. RUNNING runs are still failed at open, and rerunnable.
- **Concurrency is process-local**, which is exactly right: workflow execution
  is a singleton pinned to one reactor (see **Placement** above), so this
  process is the deployment's whole run set. A firing SINGLETON drops is
  journaled as a CANCELLED run rather than discarded — a firing that vanished
  is indistinguishable from a trigger that never fired.
- **The QUEUE is bounded**, at `PH_WORKFLOWS_MAX_QUEUED_FIRINGS` waiting
  firings per workflow (100). QUEUE means latency, not failure — but an
  unbounded queue means neither: a document-event trigger on a busy type
  enqueues faster than the workflow runs, every waiter holds its payload and
  its promise, and the lane grows until the process dies. A firing that
  overflows the depth is journaled CANCELLED exactly as a SINGLETON refusal is.
- **A sync webhook answers a refused firing without a 500.** A firing refused
  as parked, by SINGLETON, or as stale after its wait gets 409; one refused by
  a full queue or that waited past its deadline gets 429. A provider retries a
  500, and each retry would journal another CANCELLED run; 500 stays for real
  failures.
- **A firing that waited reads the workflow again before it runs.** If it is
  no longer ENABLED, was re-published, or was parked while the firing waited,
  the firing is journaled CANCELLED without running a step.
- **The run deadline starts at FIRING time, not at admission.** Queue time is
  part of the time the run took: a firing that waits past its
  `runTimeoutSeconds` for a slot is CANCELLED without executing a single step,
  rather than running its side effect long after the timeout that was supposed
  to bound it. The document read counts too.
- **PARKED holds for every trigger kind, and a restart does not clear it.** The
  park is a runtime override of the document's enabled-ness: parking writes a
  `workflow_park` row naming the published version that failed, never the
  document, so the document still says ENABLED and re-arming from it — which is
  what a reboot does for every workflow it finds — would un-park the broken
  workflow and resume firing it. A schedule or piece trigger's `trigger_state`
  row also turns PARKED, so the supervisor stops polling it; a document-event,
  document-lifecycle or webhook trigger is left unregistered; and any firing
  that still arrives is journaled CANCELLED. Only two things clear a park: a
  **re-publish** (the published version moves past the one that failed, trigger
  changed or not), and a **disable then re-enable**. Both work across a restart.
  A park blocks the registrations of the version that failed and older ones
  only: a newer version always arms, and lifts the park it outlived. Every park
  write runs on the workflow's trigger lane, with its enable and disable, so a
  park cannot land between an enable's check and its write. Lanes are per
  workflow: a slow hook delays only its own workflow, and a tick fires due
  schedules first, then runs polls alongside each other, as many as
  `PH_WORKFLOWS_TRIGGER_SLOTS`. An unresolvable
  piece leaves a PARKED row alone as well, rather than turning it ERROR and
  letting the ERROR row's own retry arm it.
- **`retryOn` empty means every error is retryable.** The schema reads "error
  classes that are retryable; everything else fails terminally on attempt 1",
  but the shipped default is an empty list, and taking that literally would
  make every `maxAttempts` a lie. A non-empty entry matches the error's class
  name exactly or appears anywhere in its message, case-insensitively, so both
  `["HostCallTimeoutError"]` and `["429"]` work.
- `maxAttempts` is clamped to 10 and one backoff wait to 5 minutes: each
  attempt re-runs a side effect and holds the run's worker slot.
- **Only the attempt is retried, never the resolution.** A step's input is
  resolved once, before the first attempt, because resolution reads the scope
  and nothing an attempt changes: an `UnresolvedReferenceError` names a key
  that will not exist on attempt five either. A resolution failure fails the
  step immediately, with no backoff waits spent on it.
- **A retry wait is clipped to the run deadline, and the deadline wins.** A
  backoff longer than the time left is served out only as far as the deadline,
  and then the step gets no further attempt: running one would be a side effect
  after the run was already over. The attempt that failed is still journaled,
  no error port is taken — nothing downstream may run after the run has ended —
  and the run reads CANCELLED, since the clock stopped it rather than the
  workflow failing.
- **A run its deadline cancelled can be rerun**, like a FAILED one: it is
  journaled with the error name `RunDeadlineExceeded`, and the rerun replays
  the steps that finished. A firing refused before it ran (parked, SINGLETON,
  stale, queue full, expired in the queue) is CANCELLED without that name and
  is not rerunnable; fire the workflow again instead.
- A step that DECLARES a `retry` block overrides `defaultRetry`, whatever the
  block resolves to — `{maxAttempts: 1}` is an author saying "not this one".
- A step with no `retry` takes the workflow's `defaultRetry`, else its action's
  default retry. A `defaultRetry` that retries nothing (the document's initial
  `{maxAttempts: 1}`) counts as unset, so the action's applies.
- An **INDETERMINATE** step is never retried and never replayed: a retry would
  be a second write. A rerun does execute it again, so it can write twice. See
  **Indeterminate steps** below.

## Indeterminate steps

A piece's call of its host is capped (`PH_WORKFLOWS_HOST_CALL_TIMEOUT_MS`, 10s,
raised to the step's own `timeoutSeconds` when that is longer; a trigger hook
or a design-time call takes the same cap, raised to its own timeout), and always
clipped to end a margin before the step's kill deadline, so the call's own
timeout is what the step reports. A **writing** call that times out —
`store.put`, `store.delete` — may well have been committed, so the step records
`INDETERMINATE` rather than FAILED: reporting a failure for a write that landed
is a claim nobody can stand behind, and it was happening (the 10s cap against a
dispatch under load). A reactor write still unfinished at the step deadline
(`ReactorJobPendingError`) is INDETERMINATE the same way. A read that times out
is an ordinary failure, and a call with no time left before the deadline is
not sent at all.

An INDETERMINATE step **takes no port**, so no error branch claims to have
handled it, and the run fails naming the state. It is not retried, and a rerun
does not replay it — only SUCCEEDED and REPLAYED steps replay. A rerun
**executes it again**, so a write that did land the first time is made a second
time; check its target before rerunning such a run. Workflow Studio renders it
in its own tone.

**Design-time tests carry it too.** `testStep` reports
`SUCCEEDED | FAILED | INDETERMINATE`, a trigger test whose hook made an
unconfirmed host call records INDETERMINATE, and such a test run is journaled
FAILED rather than green — the same answer a real run gives. An INDETERMINATE
last test is not a sample either: a draft step reading it is told to test that
block again, since it has no confirmed output to stand on. Collapsing the three
states to two is how a write-unconfirmed test came to read as a pass.

## Expressions

Every string in a step's config is a template, nested strings in objects and
arrays included. A field's `propertySettings[].mode` is editor-only: it picks
the control (the typed one, or the free expression box) and has no effect at
run time.

- **Literal braces.** `\{{` is a literal `{{`: `"Dear \{{name}}"` reaches the
  piece as `Dear {{name}}`.
- **Paths.** `trigger.payload.x`, `steps.<key>.output.y`, `steps.<key>.error`
  and `variables.<key>`. Brackets read keys that are not plain names, and array
  indexes: `steps.fetch.output.headers["content.type"]`, `output.items[0]`.
- **Raw or text.** When the trimmed field is exactly one `{{…}}`, the field
  takes the raw value (a number stays a number, an object an object). Any other
  string is text, and each expression is interpolated: `null` as the empty
  string, objects and arrays as JSON.
- **Unresolved references fail the step.** A path that names nothing fails with
  `Unresolved reference {{steps.x.output.y}}`. The optional form
  `{{steps.x.output.y?}}` resolves to `null` instead. A path whose value is
  `null` is not missing.
- **Fallbacks.** `a || b || 'default'` takes the first term whose value is not
  `null` or `""`. A missing path falls through to the next term; the last term
  fails when missing, unless it is a literal or ends in `?`. Literals are
  single- or double-quoted, with `\` escapes.

Edge conditions are templates too. A condition with an unresolved reference
fails the run.

## `./testing`

`@powerhousedao/reactor-workflow/testing` re-exports the piece layer: the
loader, the worker and its pool, the executor, the coordinator, and the
in-memory secret and connection resolvers. It is what a piece author's own
package uses to run its piece the way this reactor will, without standing up a
reactor to do it.

## Configuration

Everything the engine itself reads from the environment is prefixed
`PH_WORKFLOWS_`, and every one of these is declared under `config` in
[`packages/workflow/powerhouse.manifest.json`](../workflow/powerhouse.manifest.json)
— that manifest is the published surface a host reads, this table is the
explanation behind it.

| Variable                              | Default                 | What it sets                                                                                                                                                                |
| ------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PH_WORKFLOWS_SECRETS_MASTER_KEY`     | generated key file      | 64 hex chars (32 bytes) encrypting connection secrets at rest (`reactor/secret-store.ts`)                                                                                   |
| `PH_WORKFLOWS_EGRESS_ALLOW_ADDRESSES` | unset                   | Addresses or CIDRs a piece may reach, widening the default policy (`reactor/lib.ts`)                                                                                        |
| `PH_WORKFLOWS_RUN_CONCURRENCY`        | from the host           | Most piece children at once (`worker/pool.ts`); unset, sized from the cores and memory, at most 32                                                                          |
| `PH_WORKFLOWS_RUN_QUEUE_DEPTH`        | `0`                     | Requests that may wait for a child before new ones are refused; `0` waits without limit                                                                                     |
| `PH_WORKFLOWS_WORKER_MEMORY_MB`       | `256`                   | Each child's V8 heap (`--max-old-space-size`); a child past 80% of it is retired                                                                                            |
| `PH_WORKFLOWS_WORKER_MAX_REQUESTS`    | `1000`                  | Requests a child serves before it is retired                                                                                                                                |
| `PH_WORKFLOWS_WORKER_MIN`             | `1`                     | Idle children kept warm; `0` lets every idle child exit                                                                                                                     |
| `PH_WORKFLOWS_TRIGGER_SLOTS`          | `1`                     | Children reserved for trigger hooks                                                                                                                                         |
| `PH_WORKFLOWS_RUNS_IN_FLIGHT`         | 8 × the pool            | Runs admitted at once across workflows (`reactor/run-dispatcher.ts`)                                                                                                        |
| `PH_WORKFLOWS_ADMIT_MAX_ELU`          | `0.8`                   | Main-thread event-loop utilization above which no new run is admitted; one always runs                                                                                      |
| `PH_WORKFLOWS_MAX_QUEUED_FIRINGS`     | `100`                   | Firings of ONE workflow that may wait for its concurrency slot; past it a firing is journaled CANCELLED (`reactor/run-gate.ts`)                                             |
| `PH_WORKFLOWS_POLL_INTERVAL_MS`       | `60000`                 | Cadence for a polling trigger that names none of its own                                                                                                                    |
| `PH_WORKFLOWS_WEBHOOK_RECONCILE_MS`   | `900000`                | How often a webhook trigger re-registers with its provider                                                                                                                  |
| `PH_WORKFLOWS_WEBHOOK_TIMEOUT_MS`     | `30000`                 | How long a sync-mode delivery holds the provider's socket                                                                                                                   |
| `PH_WORKFLOWS_PIECE_MAX_FILE_BYTES`   | `8388608`               | File-size ceiling for FILE-property hydration and `ctx.files.write`                                                                                                         |
| `PH_WORKFLOWS_HOST_CALL_TIMEOUT_MS`   | `10000`                 | Cap on one call a piece makes of its host; raised to the step's own timeout when that is longer, clipped to the step deadline (`activepieces/context/limits.ts`)            |
| `PH_WORKFLOWS_ATTACHMENT_CACHE_BYTES` | `1073741824`            | Downloaded attachments kept on disk by content (`engine/attachment-cache.ts`); `0` is off                                                                                   |
| `PH_WORKFLOWS_RUN_RETENTION_DAYS`     | `30`                    | Deletes finished runs older than this many days; `0`/`off` keeps everything (`reactor/run-retention.ts`)                                                                    |
| `PH_WORKFLOWS_SINGLETON_OWNER`        | `<host>/<journal hash>` | Names this process as the workflow singleton's owner; the default is stable per slot, so a restart re-claims once the old heartbeat is stale (`reactor/singleton-lease.ts`) |

Each numeric one parses as `Number(raw) || default`: a value that is not a
positive number falls back silently rather than failing at boot.
`PH_WORKFLOWS_WORKER_MIN` also takes `0`.

**Run retention is ON by default, at 30 days.** It used to be opt-in, which
meant unbounded growth on every host that did not know to set the variable —
measured at 743MB in three days. A journal is diagnostic, so a default window
is the honest setting and "keep everything" is a deliberate choice:
`PH_WORKFLOWS_RUN_RETENTION_DAYS=0` (or `off`, `never`, `false`, `none`) turns
it off. A value that is not a positive number falls back to the **default**
rather than to off — a typo must not remove the bound the variable exists to
set.

A sweep runs when the journal opens and hourly after, deleting runs that
finished before the window together with their step executions and run
documents, 500 runs per transaction. Unfinished runs are never pruned. The same
sweep drops trigger dedupe keys older than the longest dedupe TTL (24h); a
deleted workflow's keys go when it is deleted.

**Row width is capped too**: a step's input and output, and a run's trigger
payload, are each truncated past `STEP_PAYLOAD_MAX_BYTES` (256KB) to a marker
holding the original byte count and the head of the serialized JSON. The marker
is keyed on a **reserved** key whose value is a versioned sentinel, so a
payload cannot be mistaken for one — the predicate used to duck-type
`{truncated, bytes, prefix}`, which is exactly the shape of a truncation report
a piece might legitimately return, and being mistaken for a marker makes a
side-effectful step re-run. Rows written before the sentinel are still read, by
their exact key set.

A SUCCEEDED step whose output was truncated **replays** on rerun rather than
re-executing: it had side effects. Its output is explicitly unavailable, so a
later step that reads it fails the rerun by name (`UnavailableValueError`)
instead of being handed a marker. A step whose piece declares a reactor
**read** has no side effect to repeat, so it re-executes and produces its
output again.

The fact **survives further reruns**. The rerun's own REPLAYED row journals the
truncation marker again (the record's `journaledOutput`), so a second rerun of
the rerun still reads a marker rather than a NULL it would take for an ordinary
replay with no output. The record handed back to a caller keeps `output`
absent either way: a marker must never sit where real data goes.

The refusal is **deep, and on every route out of resolution**. The unavailable
wrapper carries its reason on a symbol, which anything that serializes it drops
— so a path that lands one level ABOVE the wrapper (`{{steps.charge}}`, or a
bare `{{steps}}`) would have handed the piece an ordinary-looking object whose
`output` became `{}` across the worker boundary, reason and all. Resolution
therefore checks the value it is about to return at any depth, and
`resolveStepInput` checks the whole resolved input again before it crosses to
the piece.

**The secrets key is not optional in production.** Unset, `loadKey` generates
`.ph/secrets.key` in the same `.ph` tree as the bundle cache and the attachment
folders: the working directory's, or the one `PH_USER_DATA_DIR` moves it to. A
tree with no key takes a copy of one left in the working directory, as a
desktop shell's stores from before it moved are encrypted with that. A host
whose tree does not survive a restart would come back with a new key, so the
store guards against it:

- A host passes `secretsKeyFile: false` when its database outlives the working
  directory, and the store then requires `PH_WORKFLOWS_SECRETS_MASTER_KEY`
  (`MasterKeyRequiredError`). Switchboard does this when its read model is on
  Postgres.
- The first key a namespace is used with is fingerprinted into
  `secret_key_check`. Any other key is refused (`MasterKeyMismatchError`)
  instead of failing later as an undecryptable secret.

Only the host process reads any of these. The worker child is forked with an
empty environment, so the two settings it enforces travel on the wire instead:
the egress policy is compiled per request in the child, and the file ceiling is
stamped onto every request in `PieceWorker.execute` and installed by the child
before it dispatches.

### From the host

Workflows are turned on by switchboard, not here: `PH_WORKFLOWS_ENABLED`
(`"1"`/`"0"`/`"true"`/`"false"`), which loses to the host's own `workflows`
option and wins over `workflows.enabled` in `powerhouse.config.json`. Two more
switchboard-side settings shape what the runtime can do, and keep their own
names because they are not workflow settings:

- `PH_REGISTRY_URL` — or `packageRegistryUrl` in `powerhouse.config.json`. See
  the paragraph below.
- `PUBLIC_URL` (then `RENDER_EXTERNAL_URL`, then
  `HEROKU_APP_DEFAULT_DOMAIN_NAME`) — the origin a minted webhook URL carries.
  Unset, endpoints are advertised as `http://localhost:<port>`, which is not
  something a provider can call. This is **not**
  `PH_SWITCHBOARD_PUBLIC_URL`, the attachment service's base URL, which
  names the host for bearers only.

Pieces are also read from the registry the host installs packages from —
`packageRegistryUrl` in `powerhouse.config.json`, or `PH_REGISTRY_URL`. It
serves the same list, detail and bundle endpoints cloud.activepieces.com and
its CDN do, and is read ahead of both: its listing merges into the catalog and
into block search, and its tarball is the first download source tried. A host
that installs packages from no registry reads the Activepieces CDN and npm
only. There is no second setting: a package installed from that registry
already ships pieces that run in the worker, so a bundle fetched from it is no
more trusted than one that arrived inside a package.

## OAuth2 connections

An OAUTH2 connection brings its own app, or names a publisher's (below). `startOAuth` (`reactor/oauth.ts`)
builds the provider's authorize URL from the piece's `PieceAuth.OAuth2`
(`{prop}` placeholders filled from the connection's config, PKCE when the
piece asks for it) and records a pending attempt in the `oauth` namespace,
good for one exchange within 10 minutes. The host serves the redirect —
Switchboard at `<workflow package base>/oauth/callback` — and passes what the
provider sent to `completeOAuth`, which exchanges the code, stores the token
set as a managed secret named `token` on the connection and runs the
connection check. Resolution refreshes the token 15 minutes before it
expires and rotates that secret in place.

A refresh the provider refuses with `invalid_grant` (the refresh token
expired or was revoked) ends the sign-in, and so does a stored token that
cannot be read. The runtime records it on the connection as a check would:
`status` ERROR, the refusal in `lastError`, once per refusal rather than once
per poll. A REVOKED connection keeps its status. A run or poll that needed the
token fails with `OAuthSignInRefused`. The stored token is still used until it
expires. A refresh that fails for another reason (a timeout, an outage)
records nothing, and the next call tries again. The next sign-in's check
records OK.

Token requests leave from the reactor process, so they are held to the egress
policy pieces run under: `https` to a public address, or an address named in
`PH_WORKFLOWS_EGRESS_ALLOW_ADDRESSES`, over `http` too.

### Publisher apps and the relay

A connection may instead name a publisher's app (`oauth_app` in its config),
configured once per host in `workflows.oauthApps`:

```json
{
  "id": "sektar-google",
  "clients": { "desktop": "desktop.json", "web": "web.json" },
  "relay": {
    "clientId": "<the web client's id>",
    "redirectUri": "https://sektar.io/api/oauth/callback",
    "tokenUrl": "https://sektar.io/api/oauth/token"
  }
}
```

`clients` are the provider's client files (relative to the config file). A
host may pass the same list programmatically (Switchboard's
`workflows.oauthApps` option), which wins over the config file. `startOAuth`
picks, for the redirect it is given (`oauthSignInFor` in
`reactor/oauth-apps.ts`, also answered by the `oauthSignIn` query as
`DESKTOP | WEB | RELAY | NONE`):

- a loopback callback: the **desktop** client, always with PKCE;
- any other callback: the **web** client when the host has its file, sending
  the provider the host's own callback, exactly as without a relay;
- any other callback, no web client file, a `relay`: the **relay**;
- otherwise none, and `startOAuth` refuses.

The relay is a token broker the publisher runs and that alone holds the web
client's secret. Its one `redirectUri` is registered with the provider, so
hosts whose own callback is not (a cloud environment per hostname) need no
provider change. A relayed sign-in:

- sends the provider `redirect_uri` = `relay.redirectUri`, `client_id` =
  `relay.clientId`, PKCE whatever the piece says;
- sets `state` to `<nonce>.<base64url(own callback)>`: the nonce is the usual
  base64url of 32 random bytes (no dots), the callback the redirect the host
  passed, base64url without padding. The relay forwards the provider's
  parameters unchanged to that callback, which runs `completeOAuth` as ever;
  the whole string is the attempt's key;
- records the attempt with `relay.redirectUri` and `relay.tokenUrl` and no
  client secret ref (`client_secret_ref` null);
- exchanges the code at `relay.tokenUrl` with `client_id`, `code_verifier`
  and `redirect_uri`, no secret; the broker adds it and answers with the
  provider's token response;
- stores the token set with `relayed: true`, its `token_url` the relay's: every
  refresh posts `grant_type=refresh_token`, the refresh token and `client_id`
  there, again without a secret, whatever the config says by then.

A relay needs a `clientId` and two absolute `https` URLs without credentials;
otherwise it is dropped with a warning and the app kept without it. The
relay's token URL is held to the egress policy above, which a public `https`
host passes.

## Files and attachments

Bytes never cross the worker's IPC channel; host and worker share
`.ph/ap-attachment-staging/<uuid>`, one directory per step, removed when the
step returns. Directories a crashed host left behind are swept at startup.

- **In.** The host downloads every `attachment://` ref in a step's config into
  the step's directory, counting bytes against
  `PH_WORKFLOWS_PIECE_MAX_FILE_BYTES` as they arrive. Downloads land in a
  content-addressed cache first (`.ph/ap-attachment-cache`), so a later step
  or run reuses them; a step gets a copy (a clone where the filesystem has
  them), never the cache file. A URL is fetched by the worker, and its body is
  counted as it arrives too.
- **Out.** `ctx.files.write` takes a Buffer or a Readable and writes it into
  the step's directory under the ceiling. After the step the host ingests each
  file, hashing and uploading it from disk, and refuses any path the step did
  not write: outside its directory, a symlink or a hard link.
  `ctx.files.upload` stages the same way, but the host ingests the file during
  the call, over the host-call channel, and returns the ref.
- **Who may read.** A run reads the refs its own steps wrote, and the refs its
  journaled steps already held on a rerun or a step test. Anything else is the
  host's call (`canReadAttachmentRef`), made against the documents the run was
  handed: the trigger's and those its steps read. Switchboard allows a ref
  when the run's user may read one of those documents and that document
  references it, as its download route does; a cached copy is served only
  after the same check.
- **Time.** Staging and ingest count against the step's timeout.

## Sub-flows

Activepieces' `@activepieces/piece-subflows` runs unmodified (the editor pins
`0.7.0` and lists its blocks under Core): the **Callable Flow** trigger
("Callable workflow"), **Call Flow** ("Call workflow") and **Return Response**
("Return response"). Stream CSV to Subflows is not offered.

- `ctx.flows.list` answers with the Callable Flow workflows of every drive
  the calling workflow is in, itself included, that the reader may read: the
  design-time caller, else the calling workflow's run user (with no run user,
  none while auth enforcement is on). They come as Activepieces
  `PopulatedFlow` records: `id` and `externalId` are the workflow id,
  `status` is `ENABLED` only for an enabled, published workflow,
  `version.displayName` is its name and `version.trigger.settings` is its
  runnable trigger (`pieceName`, `pieceVersion`, `triggerName`, and its
  config as `input`). A workflow in no drive can list only itself. Steps, trigger hooks (but `test` and `onDisable`)
  and design-time options get it; `blockOptions` takes the edited
  `workflowId` for the last.
- `ctx.server.apiUrl` is `http://reactor.invalid`, an origin that is never on
  the network. The worker's global `fetch` hands a request to it to the host
  over the call channel, so a sub-flow call needs no public URL, no egress
  rule and no replica routing, and only a run of this reactor can make one.
  Another HTTP client fails to resolve it. `publicUrl` is the origin of
  `waitpointBaseUrl` when there is one; `server.token` throws.
- The host origin serves `POST /v1/webhooks/<workflowId>` (Call Flow) and
  `POST /v1/waitpoints/<token>` (Return Response); anything else is 404. A
  call is refused unless the target is listed for the caller (404) and is
  enabled with the Callable Flow trigger (409), or when its
  `ap-parent-run-id` names another run (403). It goes through the trigger's
  `run` hook and journals the callee's run, answering `{ runId }`.
- Call Flow's callback is a resume URL on the host origin, minted without
  `waitpointBaseUrl`, so Return Response resumes the caller in process. A
  callback on `waitpointBaseUrl` this host minted is mapped to the host
  origin too. A response no pending waitpoint takes
  answers `{ status: "gone", discarded: true }` and Return Response fails.
  Switchboard's public resume route adds `discarded` to its JSON answers too.
- The callee's run records its caller (`parent_run_id`) and, when the caller
  asked to fail on failure (Wait for Response), the waitpoint it waits on
  (`parent_waitpoint_id`). A callee that ends `FAILED`, `CANCELLED` or
  `INDETERMINATE` resolves that waitpoint with
  `{ status: "error", data: { message, runId } }`, so Call Flow throws and the
  caller fails. A callee that succeeds without Return Response leaves the
  caller waiting until its waitpoint expires, as upstream.
- A Callable Flow trigger arms without a public webhook endpoint and is never
  polled. Its workflow's public webhook URL answers 401: it is called only by
  runs of this reactor.
- A trigger's `onStart` runs once per run, before its first step, with the
  run's id as `ctx.run.id` and the trigger item as `payload`; it fails the run
  when it throws. A rerun or a resumed leg does not run it, so a rerun called
  run answers no caller. A trigger without one, or with `createTrigger`'s no-op
  default, is not called.

## Known missing features

This is what a piece can declare or call that this engine does not run. It is tracked in
[#3081](https://github.com/powerhouse-inc/powerhouse/issues/3081),
[#3090](https://github.com/powerhouse-inc/powerhouse/issues/3090),
[#3091](https://github.com/powerhouse-inc/powerhouse/issues/3091) and
[#3095](https://github.com/powerhouse-inc/powerhouse/issues/3095).

Some are **rejected** rather than run wrongly. A rejected feature is refused
wherever a user meets it: the catalog, `pieceActions`, `pieceTriggers` and
block search carry the reason as `unsupported`, and the editor lists the
block disabled; `blockDescriptor` throws `Piece "<name>": <reason>` (or
`Trigger "<name>" of "<piece>": <reason>`); enabling a trigger parks it in
`ERROR` with that message and no retry; a step or hook that reaches the
worker anyway fails before piece code runs, except `onDisable`, which still
releases what an earlier enable registered. The reason reads
`<feature> is not supported yet (<issue URL>)`.

**Triggers**

- `TriggerStrategy.APP_WEBHOOK` and `context.app.createListeners`: rejected,
  as `TriggerStrategy APP_WEBHOOK` (#3081). There is no app-level endpoint or
  listener table to route a delivery by. A strategy the engine does not know,
  or none at all, is rejected the same way. One helper decides the strategy
  (`triggerDelivery` in `@powerhousedao/pieces-framework/workflow`), and a
  trigger whose descriptor cannot be read is `ERROR` with a retry, never polled.
- `renewConfiguration` / `onRenew`: a `WEBHOOK` trigger's `CRON` strategy
  runs `onRenew` on that cron, in UTC. The next renewal time is stored on the
  trigger row, so it survives a restart. A failed `onRenew` sets
  `renew_error` (`renewError` in `triggerStates`), apart from the poll's
  `last_error`, and retries with backoff capped at the next cron slot. The
  trigger stays `ENABLED`. Any other strategy but `NONE`, or a cron that does not parse, is
  rejected as `renewConfiguration` (#3090).
- `TriggerStrategy.MANUAL` on a piece trigger: rejected, as
  `TriggerStrategy.MANUAL` (#3091). The core piece's `manual` trigger is fed by
  the host's `fire` mutation and is unaffected.
- Every `WEBHOOK` trigger's `run()` is called every 15 minutes without a
  `payload`, as a reconciliation sweep. A `run` that only maps the delivery
  either fails or fires a spurious run (#3090).
- `setSchedule({ cronExpression })` is run as a fixed interval; wall-clock
  time and timezone are lost.
- A trigger hook's `server` is the host origin (see Sub-flows), except in
  `test` and `onDisable`, where it throws.
- Outside a delivery a hook's `payload` is `undefined`; upstream passes `{}`
  (#3090).
- A webhook payload carries no raw body, and its signature headers
  (`x-signature`, `x-hub-signature-256`, `stripe-signature`, `authorization`)
  arrive redacted, so `run()` cannot verify the sender's signature (#3090).

**Auth**

- CustomAuth `refresh`: rejected, as `CustomAuth refresh` (#3091).
- `auth` as an array runs through the method whose type matches the
  connection's. The piece is refused only when none of its methods can run,
  with the first method's reason.
- OAuth2 runs with the connection's own app only: the authorization-code
  grant, with the `client_id` in the connection's config and the
  `client_secret` in its secret refs. The `client_credentials` grant is
  rejected, as `OAuth2 client credentials` (#3091). There are no
  operator-configured or Powerhouse-hosted apps, and no Activepieces
  `CLOUD_OAUTH2` / `PLATFORM_OAUTH2` connections.
- A token is refreshed at most once at a time per process. Replicas are not
  coordinated, so two can refresh one token at once; a provider that rotates
  refresh tokens may then revoke one of them.
- OIDC: rejected, as `OIDC auth` (#3091). Its connections are refused at
  check and run too.
- `server` in `validate` and `getConnectionIdentifier` is a throwing stub.
- A CUSTOM_AUTH value's props reach the piece as stored, not coerced: a
  `Property.Number` prop arrives as the string it was entered as.

**Props**

- `refreshOnSearch`: a dropdown's `searchValue` is never sent.
- An optional prop set to `null` reaches `run()` as `null`; upstream passes
  `undefined`.
- A DYNAMIC prop's value is not coerced against the props it resolved to, so
  an ARRAY inside it arrives as parallel arrays rather than rows.
- Dynamic resolvers nested in ARRAY items or DYNAMIC output can't be called.
- CUSTOM props carry only their type.
- DYNAMIC prop keys are not escaped, and an `options()` that throws gets no
  disabled-dropdown fallback (#3091).

**Actions**

- `errorHandlingOptions.retryOnFailure` with `defaultValue: true` becomes the
  action's default retry (3 attempts, exponential from 5s) unless the action
  declares a `defaultRetry`. `continueOnFailure` is ignored.
- `test` is never called.
- `run.canPause` is `true` in a run and `false` in a single-step test, where
  `createWaitpoint`, `waitForWaitpoint` and `run.pause` throw.
- `createWaitpoint`, `waitForWaitpoint` and the deprecated `run.pause` (both
  pause shapes) suspend the run (#3218): the step and run go `WAITING` and
  the run gives up its worker, its admission slot and its `concurrency`
  slot. A resume goes through admission again, re-runs the waiting step as
  `RESUME` with `resumePayload`, and gets a fresh `runTimeoutSeconds`.
- A step has at most one live waitpoint, as upstream: a second
  `createWaitpoint` in the step, a retry of it, or a retry of a create whose
  answer was lost gets the same waitpoint and resume URL, already resolved if
  its resume came before the step paused. Once the step resumes, it can wait
  again on a new one. Only the hash of a resume URL's token is stored, so the
  URL is re-issued only within the leg that minted it; a step that would get a
  live waitpoint from an earlier leg fails instead (unreachable today).
- A waiting run resumes on the waitpoint its step waits on, or on a WEBHOOK
  link a step that succeeded created (Create Approval Links, then Wait for
  Approval), as upstream. When the run starts waiting, the waitpoints of
  steps that failed close `CANCELLED`; when it resumes on such a link, the
  waitpoint its step waited on closes. Only the expiry of the waitpoint it
  waits on ends the run; a link that expires just closes. A resume already
  delivered wins over that expiry.
- Every end of a run (succeeded, failed, cancelled, expired, or failed by the
  orphan sweep) closes its waitpoints and fails its waiting step. A resume
  URL of a closed waitpoint, or of a run that has ended, answers `gone`, and
  the editor refuses to resolve it.
- One poller on the singleton owner wakes due `DELAY` waitpoints and expires
  overdue ones, in batches, on a single timer armed for the next due time
  (re-checked at least every five minutes). An expiry and the run it ends are
  one transaction. Each pass also ends, `CANCELLED` with `WaitpointNotLive`,
  a WAITING run whose waitpoint closed without ending it.
- Not yet: a run left `RUNNING` by a crash after it resumed is failed, not
  resumed (#3224).
- A run resumed on a definition that was re-published meanwhile rebuilds it
  by replaying the workflow's global operations below the revision it pinned,
  from the latest `UPGRADE_DOCUMENT` snapshot, without denied or undone
  operations. This is not the reactor's own rebuild (keyframes, upgrade
  transitions); when the result does not hash to the pin, the leg fails.
- A WEBHOOK waitpoint needs the host's `waitpointBaseUrl`; without it
  `createWaitpoint({ type: "WEBHOOK" })` throws, except in Call Flow.
- A resumed run reads steps journaled before it waited from the journal: a
  truncated or redacted output is unavailable to later steps, and a document
  output is its reference, not the document.
- `requireAuth` defaults to `false` in the descriptor; upstream defaults to
  `true`.
- `run.respond` and `run.stop` answer the request the run holds: a
  `responseMode: "sync"` webhook delivery, or a `POST <resumeUrl>/sync` for
  the leg it resumed. The first answer wins and later ones are ignored; within
  a step the last of `respond`, `stop` and `waitForWaitpoint` wins, as
  upstream. The answer goes out when the step returns, with status 200 and
  body `{}` by default; a string body goes as text, anything else as JSON, and
  `set-cookie` and framing headers are dropped. The answer is served on the
  host's origin, so it always carries `x-content-type-options: nosniff` and
  `content-security-policy: sandbox`, over any the step sets: a step's HTML
  renders without scripts or the origin's cookies. Unlike upstream, any step may
  answer, not only one of the trigger's piece. `run.stop` ends the run
  `SUCCEEDED` and skips the steps after it.
- A run that pauses answers the held request with its waitpoint's
  `responseToSend`; without one, a sync webhook answers 202 with the run's
  status. A `/sync` resume is held up to `PH_WORKFLOWS_WEBHOOK_TIMEOUT_MS`
  (504 after), and answered with the run's status when the leg ends or waits
  without responding. One whose waitpoint closes, or whose run ends, before a
  leg resumes on it (including a resume that fails to start) answers 409 with
  the run's status and error.
- The deprecated `generateResumeUrl` links to the waitpoint the step's
  deprecated `run.pause` creates (one link per step). A step that pauses some
  other way, or that already made a waitpoint, leaves that link dead.
- `connections.get`, `tags`, `agent` and `server.token` throw. `server` and
  `flows.list` are served as described in Sub-flows; a single-step test gets
  neither.
- `ctx.store` checks the key length on `put` only; `get` and `delete` of an
  over-long key answer as if it were absent.
- `flows.current.version.id` is a constant. `project.id` is `reactor` on
  every reactor: the reactor is the project, as it is for `ctx.store`'s
  PROJECT scope.

**Files**

- Trigger hooks cannot read `attachment://` refs, and a trigger's
  `ctx.files.write` returns an inline data URI rather than a ref.
- `ctx.files.upload` returns the attachment ref as both `id` and `url`; the
  `url` is not an HTTP URL. In a trigger hook both are the inline data URI.
  Without an attachment store an action's call throws.
- A webhook body that is not JSON or form data is decoded as UTF-8 text, so
  binary and multipart deliveries are corrupted.
- A step cannot read back a file it wrote: its `apfile://` token only becomes
  a ref once the step returns.
- A Buffer or `ApFile` returned in an output is serialized as a JSON number
  array, not ingested as a file.
- A written file's content type is inferred from ten extensions; others are
  `application/octet-stream`.

**Piece**

- `deprecated` is not in the descriptor.
- Every piece gets the current context shape, whatever its `getContextInfo`
  says.
- Reads of context members outside the documented surface are tracked but not
  reported.
- A piece's setup markdown can describe Activepieces features this engine
  does not serve, such as the webhook URL's `/sync` and `/test` forms (#3095).

## Running the tests

```sh
pnpm build            # dist/worker-entry.js, which the piece suites fork
pnpm test
```

Bundles fetched from npm are cached in `node_modules/.cache/ap-bundles`; the
suites that need one skip when it cannot be fetched, so the offline run is
smaller but green. Two suites need the docling piece's own package checked out
beside this repo, and skip otherwise.

The suites set the variables above themselves where they need to — a mock
service on loopback is reached by widening
`PH_WORKFLOWS_EGRESS_ALLOW_ADDRESSES`, and the secret-store suites set a master
key so no run picks up a developer's key file. The two live piece suites read
`DOCLING_E2E_URL` / `DOCLING_E2E_API_KEY` and `PAPERLESS_E2E_URL` /
`PAPERLESS_E2E_USER` / `PAPERLESS_E2E_PASSWORD`, and skip when unset.

`test/upstream/` holds Activepieces' own engine tests, generated by
`pieces-framework`'s sync (see its
[`UPSTREAM.md`](../pieces-framework/UPSTREAM.md#conformance-suite-for-reactor-workflow))
and run against this engine through the adapters in `test/upstream-adapters/`.
A case this engine is known to fail runs as `it.fails` and names the issue that
fixes it; never edit those files by hand. To regenerate them:

```sh
pnpm --filter @powerhousedao/pieces-framework sync-upstream -- --tag d078d47750b53c13b837b2bec86b0402b4bff94f --from <activepieces checkout>
```

## Design documents

[`docs/plan`](./docs/plan) holds the specifications this engine was built from —
the automation spec (08), the piece-loading architecture (06), the secrets
service (09) and the HTTP routes (10) are the ones worth reading first.
