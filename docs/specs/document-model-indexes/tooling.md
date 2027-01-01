# Developer and agent tools

[Document model indexes](../document-model-indexes.md) · [Inspect](#inspect-and-check-the-package) · [Preview](#offline-preview-and-explanation) · [Diagnose](#debugging-a-missing-hit) · [Error actions](./queries.md#error-handling-for-clients-and-agents)

Use the same description for editor completion, CLI reports, Devtools and agents. Start with the authored package. Use a caller-bound client only for live questions. A package report can name private dependencies. Never return that report from a live endpoint.

## Inspect and check the package

Run from the Powerhouse package root. The [existing commands](../../../clis/ph-cli/src/commands/model.ts) load project code. Use them only on a trusted project. Inspect an unfamiliar packed manifest as data without loading its modules. Inspection describes the package. A separate check validates it.

If `ph model check` reports `PH-IMPORT-FAILED`, inspect the source and its physical path, including the target of any directory link. The [definition loader](../../../packages/codegen/src/utils/definition-source-importer.ts) checks which file Vite will evaluate. A `?` or `#` in a directory or filename can turn part of the path into a query or fragment. Move the project to an unambiguous path and rerun the check. A direct Node.js import can succeed even when the Vite loader rejects the path.

| Task | Command and decision |
| --- | --- |
| Find an existing lookup before writing one | `ph model inspect --json`. Search `families[].versions[].indexes[]` and `packageIndexes[]`. Read `publications[]` for GraphQL names and bindings. |
| Locate a declaration | `ph model inspect test/todo@2 --json`. Match `documentType`, `version` and `name`. Use `declaration.specifier` to edit and `handle` to import. The [selected path](../../../clis/ph-cli/src/services/model/inspect.ts) includes `definition` and describes only that model version. It omits the package and publication collections. Never treat omitted collections as empty. |
| Validate an edit | `ph model check --json`. Require `profile: "edit"`. Check the source graph, exports, operators, types, references, projections and bindings. No preexisting build is required. |
| Check for release | `ph model check --release --json --against ./previous/index-manifest.json`. Require `profile: "release"` and review compatibility and host findings. `ph build --release --against ./previous/index-manifest.json` additionally verifies the staged artifacts, declarations, selector targets, collection and public schemas before recording approval. |
| Verify the actual package | `ph model check --prepack --json`. This is a [separate response](../../../clis/ph-cli/src/services/model/check.ts). Require exit 0 and `decision: "approved"`. It checks existing approval without loading code. |

**Parse before acting.** Except for prepack, expect exactly one JSON report on stdout with `kind`, `formatVersion`, `status`, `sourceSet` and `diagnostics[]`. Logs belong on stderr. Preserve [exit codes](../../../clis/ph-cli/src/services/model/run.ts). Exit 0 can mean `ok` or `skipped`. Only `ok` with the expected inventory permits the next step. A package with only package plans or restrictions must participate in checks. Exit 1 means `invalid`. Exit 2 means `failed` or the command could not start. For example, an unknown version returns `PH-INSPECT-SELECTION-UNKNOWN`, while a malformed selector can produce only stderr. Stop on malformed, unsupported, inconsistent or missing reports. Never parse prose to recover a missing field.

- **Inspection.** Upgrade the [inspection report](../../../packages/document-model/src/definition/tooling/inspect/types.ts) from `powerhouse.definition-inspection` format 3 to 4. Provide empty arrays for checked collections with no entries. Keep `definition`, family digest and model discovery identity unchanged. Sort named entries by logical ID, versions numerically and publications by coordinate. An older format cannot establish that a model lacks indexes.
- **Check.** Keep [`powerhouse.definition-check` format 3](../../../packages/shared/document-model/definition-types.ts). Include one `kind: "package"` inventory entry for a managed catalog using package name, `./package.json` and `catalogDigest` as its `digest`. Compare it with inspection's `catalogDigest` for the same build inputs before relying on both. This digest covers the full package's checked plans, restrictions, dependencies and bindings, including any selector revisions. A selected report still carries the package digest from the same inventory or explicitly omits it when that inventory was not loaded. Use full inspection to compare. Never use a family digest or `sourceSet.digest` as a plan digest.
- **Schemas.** Publish versioned JSON Schemas and matching types at `document-model/tooling` for each report kind. Generate the human renderers and client fixtures from the same fields. Reject an unknown required feature or incompatible format. Tolerate additive optional fields. Test round trips across CLI, Devtools and installed packages.

This **excerpt** identifies the edit location, consumer import, key order and coverage for the [Todo item lookup](../document-model-indexes.md#add-a-lookup-to-todo-v2). An agent can use it before it knows any fixture values.

```json
{
	"id": ["test/todo", 2, "byCompletion"],
	"name": "byCompletion",
	"declaration": { "specifier": "./document-models/todo/v2/index.ts", "exportPath": ["todoV2"] },
	"handle": {
		"specifier": "todo-indexes/document-models",
		"exportPath": ["TodoV2", "indexes", "byCompletion"]
	},
	"coverage": [{ "documentType": "test/todo", "coveredVersions": [2], "uncoveredVersions": [1] }],
	"key": [
		{ "type": "Boolean", "nullable": false, "direction": "asc", "nulls": "skip" },
		{ "type": "String", "nullable": false, "direction": "asc", "nulls": "skip" }
	],
	"hit": { "kind": "item", "itemId": "String" },
	"defaults": { "consistency": "eventual", "failOnProjectionError": false },
	"example": { "prefix": [false] }
}
```

A full entry includes `planDigest`, `signature`, `requiredCapabilities`, `sources`, `access`, `parameters`, `operators`, `hit`, `key`, `defaults` and `example`. Expose resolved paths, selector inputs and revisions, step and item identity, enum domains and permutations, key and payload codecs, bounds, parameter defaults, dependency graph, audience and processing restrictions. A package handle uses `["indexes", name]`. List coverage per source and family against the **known** version inventory. Qualify unknown external inventories as `inventory: "unknown"` and omit `uncoveredVersions` there. Never equate an empty uncovered set with all future versions.

A publication records its subgraph, field coordinate, `signature`, target, binding, wire names, positions, defaults and codecs. Supply a type-correct example using synthetic values. Mark required substitutions, including real container IDs, as typed slots. No sample authorizes a request. Bindings, capabilities and effective field access remain host decisions.

## Compare a release

Add `--against <file>` to full `ph model inspect --json`, `ph model check` and `ph build --release`. Use the last approved packed `index-manifest.json` from the same package and release line. Emit that data-only manifest at the package build output root. Verify its identity and provenance against release evidence. Include its digest and the comparison baseline in [release approval](../../../clis/ph-cli/src/services/release/approval.ts). Reuse the same comparison at install against the host's accepted history. Never load prior code to read a baseline.

For a first release, `--against` can name a verified absence record from the release authority instead. It contains `kind: "powerhouse.index-baseline"`, `formatVersion: 1`, `packageName`, `releaseLine`, `state: "absent"` and an `evidenceRef` to the prior package inventory or initial registration. Validate it against that authority's release history. An empty local file, an empty catalog built from the candidate or a package's self-declaration cannot establish absence. A pre-index release can serve as evidence only after inventory of its externally visible operations.

For local edits, omitting `--against` leaves impact unverified and still permits source checks. A managed release check without a verifiable baseline returns `invalid` with `PH-DM-INDEX-COMPATIBILITY` and exit 1. The release build cannot issue approval. A supplied file that cannot be read is a configuration failure, exit 2. Apply this rule if the candidate **or its recorded predecessor** has managed entries. Packages with no managed history or entries retain their existing flow. An installer also checks the actual predecessor, including removal of the last plan.

- Report `changes[]` in full inspection, sorted by logical ID and affected publication. Include `beforeDigest`, `afterDigest`, `change`, `causes[]`, `dependents[]` and `actions[]`. Use null for a genuinely absent side. The check command reports blockers and warnings through its existing diagnostics. Without a verified baseline set `change: "unverified"` and `actions: ["verifyBaseline"]`. Omit unknown digests. A verified first installation reports `added`.
- The `change` values in descending precedence are `unverified`, `removed`, `breaking`, `added`, `rebuild`, `rebind` and `unchanged`. Use sorted, unique `causes` from `inventory`, `source`, `coverage`, `selector`, `operator`, `codec`, `dependency`, `storage`, `policy`, `publication` and `signature`. Actions are `verifyBaseline`, `backfill`, `rebuild`, `rebind`, `migrateConsumers`, `drain` or `retire`. Return every required action, in that order. An unchanged plan has no actions.
- New plans need backfill. A physical strategy change may require rebuilding storage even when the semantic digest stays fixed. A route, mapper or policy-only change requires rebinding and rechecking permissions. Input, expression, selector, operator or codec changes that affect contributions require a new generation and dependent checks. A changed public signature, lost version, renamed enum symbol or reordered union arm requires a compatible publication or explicit consumer migration. Removal requires draining dependents and [retiring storage](./maintenance.md#install-rebuild-and-retire).
- Hash the canonical, resolved selector program and its transitive runtime dependencies using a versioned representation. Preserve literal values, operand and property order, control flow and captured constants. Exclude comments, source locations, machine paths, type-only imports and bundler output. Reject source reflection and unresolved dependencies. Record separate target, toolchain and artifact digests. Reproducible builds of the same target and toolchain must agree. A new toolchain requires fresh target approval and conformance evidence. A packaging-only change cannot force a new portable plan.
- Compare each selector ID and revision with the previous manifest and the accepted revision history, including removed IDs. Refuse changed executable semantics under an existing revision or reuse of a retired revision for different code. Conservatively require a new revision when the portable program changes. Require an exact, previously approved artifact for rollback. A registry change that affects evaluation must change the relevant operator version even when the selector source is unchanged. Show the changed dependency and every affected plan.

## Offline preview and explanation

Export `previewIndex` and `explainIndex` from [`document-model/tooling`](../../../packages/document-model/tooling.ts). Both return promises for JSON reports with `formatVersion: 1`, `status` and `diagnostics`. Check `status` before reading any data. Only `ok` carries successful output. Invalid input or projection returns `invalid`. An absent evaluator returns `unsupported` with `PH-DM-INDEX-CAPABILITY`. An interrupted run yields no usable report.

**Preview.** Pass a document-shaped fixture to `previewIndex(handle, fixture)` even for a global-only plan. Supply `header.id`, `header.branch`, `state.document.version` and the declared input fields. Require complete selected roots for `reads`. Check any supplied type against the handle. Validate the same scalar, identity, presence and policy rules as the projector. Never fill missing state from a live host.

For the [Todo fixture](../document-model-indexes.md#check-a-fixture-before-installing) the output is the entire contribution before any query filter. The completed item belongs here.

```json
{
	"kind": "powerhouse.index-preview",
	"formatVersion": 1,
	"status": "ok",
	"entries": [
		{ "documentId": "d1", "branch": "main", "itemId": "a", "key": [false, "Ship"] },
		{ "documentId": "d1", "branch": "main", "itemId": "b", "key": [false, "Ship"] },
		{ "documentId": "d1", "branch": "main", "itemId": "c", "key": [true, "Archive"] }
	],
	"skipped": [],
	"diagnostics": []
}
```

- `skipped[]` contains a fixture-relative `path` and a `reason` from `missing-key`, `null-key`, `null-item`, `empty-list`, `predicate`, `selector-skip`, `duplicate-set-key`, `outside-version`, `outside-container`, `filtered-source` or `no-match`. A missing optional list uses `empty-list`. A null list title in `byTitle` gives `{ path: ["state", "global", "title"], reason: "null-key" }`. A duplicate item ID is an error. Report both locations and return no `entries`, even for earlier valid items.
- For a composed plan key `sources` by declared alias, including an explicit empty array for an empty source. Resolve upstream handles against those fixtures. Require a coherent document for shared identities, even across aliases. Use `membership` and `grants` to model a single synthetic caller. A missing or misspelled section, unknown alias, unresolved edge or malformed grant is `PH-DM-INDEX-INPUT`. An explicitly empty grant list denies access. A simulated grant cannot override a declared restriction or authorize a live request.
- Run selectors through the approved offline reference executor with the [same isolation and budgets](./model-indexes.md#custom-selectors-and-enum-keys). Never invoke the function directly on failure. An unsupported provider, executor or adapter produces `unsupported`. Plain model previews work without a database, network or host. Inspection and explanation never execute a selector.

**Preview a join.** This is a test of the [country lookup](./package-indexes.md#joins) in the example billing package. Fixtures for direct bindings need only the required paths. The third argument uses query options for key constraints, `branch`, containers and `params`. Preview the ordered result before pagination. Reject live-only options, including cursors, write proofs, subscriptions and external processing.

```ts
import { previewIndex } from "document-model/tooling"
import { invoicesByCountry } from "./indexes/index.js"

const preview = await previewIndex(invoicesByCountry, {
	sources: {
		invoice: [{
			header: { id: "i1", branch: "main" },
			state: { document: { version: 1 }, global: { customerId: "c1", status: "OPEN" } },
		}],
		customer: [{
			header: { id: "c1", branch: "main" },
			state: { document: { version: 1 }, global: { country: "DE" } },
		}],
	},
	membership: [
		{ driveId: "d", branch: "main", parentFolder: null, kind: "file", id: "i1" },
		{ driveId: "d", branch: "main", parentFolder: null, kind: "file", id: "c1" },
	],
	grants: {
		subject: "reader",
		drives: ["d"],
		documents: [
			{ id: "i1", branch: "main", scopes: ["global"] },
			{ id: "c1", branch: "main", scopes: ["global"] },
		],
	},
}, { driveId: "d", eq: ["DE", "OPEN"] })
```

A drive grant supplies the container read and the declared structure edges. A `folder` edge uses its node ID. `parentFolder` is a folder ID or null for the root, matching [`DriveNodeRecord`](../../../packages/reactor/src/client/drive-nodes.ts). A `file` edge uses the document ID. A document grant supplies visibility and the listed scopes under the field policy. An optional `paths` array of descriptor segment arrays narrows it to exact authorized paths. Supply `grants.audiences` for plans requiring named audiences. Keep fixture bindings local to this run.

Expect one hit `{ documentId: "i1", branch: "main", key: ["DE", "OPEN"] }`. Remove just the `c1` document grant and expect no hit. Removing the requested drive grant instead rejects the simulated request with `INDEX_DENIED`. Represent a simulated query failure as `status: "invalid"` with `error` using the [read error shape](./queries.md#error-handling-for-clients-and-agents). Explain binding, filtering and grouping decisions only for the supplied fixture.

**Explain.** Use the exact same query object as the read. Resolve the declared semantics without running it.

```ts
import { explainIndex } from "document-model/tooling"
import { TodoV2 } from "./document-models/todo/index.js"

const handle = TodoV2.indexes.byCompletion
const options = { prefix: [false], limit: 25 } as const
const explanation = await explainIndex(handle, options)
```

On success `kind: "powerhouse.index-explanation"` carries `planDigest`, `normalized`, `order`, `hit`, `dependencies`, `steps` and `requiredCapabilities`. Here `normalized` includes `prefix: [false]`, `branch: "main"`, `consistency: "eventual"` and `failOnProjectionError: false`. Show codecs, null rules, parameter positions, predicates in evaluation order, short-circuits, barriers, tie-breakers and reduction boundaries. Mark host-selected limits and strategy as unresolved. Never include opaque tokens.

## Live discovery and diagnosis

After narrowing the read client, use these async methods on the **same admitted route**. Discovery and explanation disclose no candidate data. Apply the [view rules](#operational-access-and-diagnostics) and the normal release checks on every invocation. Return JSON data with `formatVersion: 1` or reject with a [client error](./queries.md#error-handling-for-clients-and-agents).

| Reader call | Successful result |
| --- | --- |
| `client.read.inspectIndexes()` | `kind: "powerhouse.index-catalog"` and `entries[]` sorted by public ID. Each entry has its public `id`, `signature`, `defaults`, `modes`, `limits` and approved `externalProcessing[]` choices. Names and bindings are route-specific. An unavailable catalog fails the request. |
| `client.read.explainIndex(handle, options)` | `kind: "powerhouse.index-explanation"`, `binding: "matched"`, effective `defaults`, `modes`, `limits`, public `order` and redacted `steps`. Validate the plan digest after admission, signature and container checks. An admitted mismatch returns `INDEX_PLAN_MISMATCH`. A successful explanation proves neither data readiness nor a result. |
| `client.read.explainIndex(handle, options, { documentId: "d1" })` | The same explanation plus `failure`. A relevant and authorized current failure returns `{ code, repair }`. Otherwise return `null`. This includes a healthy source, a withheld source and an unknown ID. Never infer document existence from this field. |

`modes` lists supported `consistency` values, `snapshot` and `subscribe` flags, query kinds and public capabilities such as isolated selectors. `limits` includes `defaultPageSize`, `maxPageSize`, `maxTimeoutMs`, applicable argument bounds and supported snapshot lifetimes. No limit depends on hidden data. Discovery cannot bypass container checks to obtain a digest, current availability or document status. A known generic method alone cannot establish support for a given plan. GraphQL exposes the admitted [schema view](./graphql.md#graphql-discovery-and-execution). A discovery or diagnostic operation there requires its own approved binding.

The optional `failure` record is diagnostic data on a **successful** explanation. It has its own closed set of codes and repair actions. These actions provide guidance only. No probe triggers a write.

| Probe code | `repair` | Meaning |
| --- | --- | --- |
| `PH-DM-INDEX-IDENTITY` or `PH-DM-INDEX-INPUT` | `correctInput` | The authorized source owner can check identity or value validity. |
| `PH-DM-INDEX-SELECTOR` or `PH-DM-INDEX-EXPRESSION` | `reviewProjection` | Reproduce the failing computation on a supplied fixture. |
| `PH-DM-INDEX-LIMIT` | `checkLimits` | Compare the declaration with public bounds. |

Expose no other receipt code. A failure outside these safe classes can keep the query incomplete without exposing details. A request that fails admission or execution uses the [query error table](./queries.md#error-handling-for-clients-and-agents) instead.

Use placeholders for arguments in live steps. Show only approved strategy and reduction details. For a composed plan, a document probe can target only a publicly addressable source under the exact request. Qualify a public arm when necessary. Do not search private aliases or return a source trace. For a union pass a zero-based integer `arm` identifying a public row source. Omitting the arm or passing `null` is invalid. For a single source omit `arm`. A failure must be relevant at the diagnostic read's own cut. It can clear between a failed read and its explanation. A repair or permission change during release requires a fresh check. The diagnostic never replays a failed query under stronger authority.

A caller can explain a write immediately after `.readable`. Evaluate relevant pending inputs under the same visibility rules as the query, including a pending deletion or repair. Recheck the observed input and version, or its absence, after final admission. On a routed read the owner must confirm that evidence after coordinator callbacks. Retry within the original deadline on a change. Take advertised modes and limits from the confirmed cut, including text encoder availability.

An explanation accepts the same cursor and write receipt as the corresponding query. It checks ownership and consistency without advancing the cursor or running a text encoder. A retained snapshot is strict, so its explanation reports `failure: null` even if the live projection has failed since page one. Omit the cursor to diagnose that newer failure. A receipt for a write after the snapshot makes the pinned request stale. Start a new query to include the write.

### Read through MCP

A host with HTTP MCP enabled can opt into [three read tools](../../../packages/reactor-mcp/src/tools/indexes.ts). Declare the plans separately from the browser and GraphQL routes. For the example Todo package, add this entry to `indexes.routes`.

```json
{ "kind": "tool", "plans": [["test/todo", 2, "byCompletion"]] }
```

1. Call `inspectIndexes` with `{}`. Choose an entry by its public ID and signature. Copy `entry.request` as a unit. It contains a versioned request ID, the query kind, a host reference and strict read options. The ID tuple at `entry.id` identifies the listing. The object at `entry.request.id` is the wire format.
2. Fill in `request.options`. For open items on `byCompletion`, add `prefix: [false]`. For a full key use `eq`. A `range` applies to the component after the prefix. Include any required drive, folder, parameters or search input. For ranked plans, read `signature.search` and [check the encoder slots](./specialized.md#reading-a-vector-index-with-text). A required `signature.cut` means the request needs a certified history cut. Check the entry's limits before setting `limit` or `timeoutMs`. An invalid bound returns `INDEX_INVALID_QUERY`.
3. Send `{ request }` to `explainIndex` and then to `queryIndex`. Add `probe: { documentId: "d1" }` beside the request for an authorized explanation of a specific input. Check `isError` before reading `structuredContent`. Follow `_meta.error` on a managed failure. An SDK rejection before execution has no managed result. Check the tool's input schema in that case.
4. Stop when `nextCursor` is null. Otherwise use `nextCursor` in the next request's `options.cursor` and preserve the other options. Follow the [coverage rules](./queries.md#consistency-and-failures) before interpreting an empty page.

Switchboard allocates one opaque reference per approved tool plan when the host starts. The reference selects that exact binding. A live catalog never supplies a digest. The host resolves the reference to its pinned digest and performs the same checks as a packaged request. Recheck the caller even when the reference came from a previous read. A stale or mismatched reference on an otherwise valid, admitted request returns `INDEX_PLAN_MISMATCH`. Inspect again, confirm the intended signature and start a new read. Never resume an old cursor across a changed binding.

A live edit never changes the approval for a route. If the installed plan changes or disappears, the route omits it from inspection and returns `INDEX_DENIED` on a read. Stop the read. A denial alone cannot tell a caller whether a plan exists. Operators can check the host log for `PH-DM-INDEX-BINDING`, restore the approved plan or review the replacement and restart the host. Inspect again after restart.

A client with a [checked package](#inspect-and-check-the-package) can use `const { request } = indexTransportRequest(TodoV2.indexes.byCompletion, options)` from `document-model`. Send `{ request }` to the tool. Keep the optional abort signal on the client. Pass that same inner request to `decodeIndexPage(TodoV2.indexes.byCompletion, request, page)` to validate the result against the query. This request carries `planDigest`. Each request must supply exactly one of `reference` and `planDigest`. Custom MCP hosts without a reference provider require the checked package form.

The host binds each call to the current MCP grant, including its app key and any host session. Anonymous requests stay anonymous. The host runs one fixed operation on the [tool route](../../../packages/reactor-api/src/graphql/indexes/tools.ts) and rechecks access before release. The tools do not offer subscriptions. Without a configured tool plan, an ordinary MCP server exposes none of these tools. A signer, a typed route or a GraphQL publication alone grants no tool access.

## Operational access and diagnostics

Apply the [inspection service's operator check](../../../packages/reactor-api/src/graphql/inspection/subgraph.ts) to host-wide status, install, publication, provider approval, retry, rebuild, withdrawal and retirement. Restrict the operator to explicitly authorized actions, tenants and plans. Enforce the host-session prohibition on administration. `OPEN`, document ownership and a successful index lookup confer no operational access.

The host injects `indexAdmin` into its authorized operator service. A read client has no admin accessor. The following methods return promises for `formatVersion: 1` records. Authorize every call, including duplicate requests. Use the same plan ID, digest and tenant binding as the active catalog.

| Operator call | Successful record |
| --- | --- |
| `indexAdmin.status(handle)` | `kind: "powerhouse.index-status"`, `planDigest`, `generations[]` with `generation`, `phase`, `serving`, `coverage`, opaque `scanPosition`, `pending`, `oldestPendingMs`, `failures[]`, `lastSuccess`, `blockedBy[]` and `nextAction`. Include comparison, transfer, restore and purge obligations separately. Bound detail and paginate with `nextCursor` and `status(handle, { cursor })`. |
| `indexAdmin.retry(handle, { generation, workRef, requestId })` | Retry one scoped work item from status. A separately authorized plan retry uses `all: true` in place of `workRef`. Never infer all from an omitted argument. |
| `indexAdmin.rebuild(handle, { generation, requestId })` | Request a replacement of the named serving generation under the same digest. A rebuild preserves current reads until [verified cutover](./maintenance.md#replacing-a-serving-generation). |

A status page covers at most eight generations and 25 failures per generation. Follow `nextCursor` even if only one generation appears. Each call reads current progress. The cursor positions the next page and grants no access. A repair can remove an item between calls. Refresh from the first page to see newly queued work.

`pending` counts outstanding source projections, feed projections and queued join invalidations. One invalidation can affect many roots. `oldestPendingMs` measures the age of the oldest of those work items. An unfinished drive scan or replacement scan gives `scanning` coverage. A queued join update, comparison debt or unresolved feed failure keeps coverage below `complete`. The generation summary covers preparation of the read model. A caller still needs a strict complete query to decide absence.

Each entry in `failures[]` reports `ageMs`, `code` and `nextAction`. The age of a grouped feed failure starts at the oldest outstanding failure. `blockedBy[]` contains a code and action for each generation blocker. An operator with status permission alone can read diagnostics. Only an operator with permission to retry a specific eligible item receives `retryWork` and its opaque `workRef`. A retry checks that permission again.

Other actions are `none`, `wait`, `correctInput`, `reviewPlan`, `restoreDependency`, `rebuildView` or `rebuild`. `rebuildView` directs the host operator to repair the underlying document view from its history. `rebuild` requests a replacement index generation. These are recommendations. Mutating actions require independent permission.

Both actions return `{ kind: "powerhouse.index-action", formatVersion: 1, action, operationId, generation, status }`. Status is `accepted`, `running`, `completed` or `failed`. `indexAdmin.status(handle, { operationId })` returns that action record with its current status. Scope an idempotency key to tenant, actor, plan, action and request ID. A repeated identical request returns the original operation and target generation. A changed payload, expired reference or stale generation cannot schedule new work. Do not resubmit an uncertain action under a fresh ID. A deterministic failure needs a corrected input or plan. Rebuilding identical code cannot repair it.

| View | Allowed detail |
| --- | --- |
| Offline source and fixture | Show declared paths and the user's own fixture values and diagnostics. Never fetch production inputs to complete a fixture. |
| Live discovery and explanation | Show only the admitted route's public contract and approved strategy details. Keep internal relations, unadmitted dependencies and field paths private. Reveal the caller's own parameter values only by explicit local display. |
| Operator | Show generation, phase, progress, bounded counts, age, code and opaque work references within the granted scope. An operator can retry a work reference without learning a source ID. Keep values and raw exceptions out. |
| Document detail | Require current authorization for the exact source and every contributing obligation in addition to the requested view. A reader can request failure status for their own admitted query and document. Return a safe code and repair hint only for a relevant visible failure. Unknown, withheld and unrelated references yield the same empty diagnostic. Never enumerate other failures. |

Keep failure receipts limited to the internal binding, revision, outcome code and work evidence needed for repair and replay. Discard raw exception text. Use a separate restricted audit record for policy changes, provider approvals, administrative operations and outcome decisions. Record actor reference, tenant, action, time, policy revision, outcome and correlation ID under a bounded host retention policy. Exclude keys, query text, row contents, auth state and opaque tokens. Enforce erasure and locality on diagnostics and audits. Never include protected inputs or stack traces in ordinary telemetry.

## Definition diagnostics

Show a dependency trace for each result field, predicate and source, including scope, codec, operator version, inferred locality, access requirements, materialization strategy and reasons for refusing pushdown. For selectors show the declared reads, bundle identity and revision. Explain why the dependency exists, for example `byRiskLevel → case.when → doc.state.global.riskScore`. Keep production values, denied bindings, raw SQL, cursors and opaque write proofs out of the trace.

| Definition diagnostic | Repair |
| --- | --- |
| `PH-DM-INDEX-PATH` | Point to the invalid segment and offer compatible fields from the exact descriptor. |
| `PH-DM-INDEX-REFERENCE` | Replace JavaScript conditionals on references with `eb.case()` or a selector. Show the offending expression. |
| `PH-DM-INDEX-EXPRESSION` | Name the unsupported Kysely node, operator, argument or type mismatch and list the supported signatures. |
| `PH-DM-INDEX-SOURCE` | Show ambiguous aliases or missing source bindings. Suggest `$id` for canonical identity. |
| `PH-DM-INDEX-ACCESS` | Identify the declared dependency forcing locality or the disallowed scope. Require an allowed projection. |
| `PH-DM-INDEX-GRAIN` | Name the multiplying join and require a contribution identity and compatible unit. |
| `PH-DM-INDEX-ORDER` | Identify the tuple position and the missing, repeated or incompatible symbol or null setting. Show the required component signature. |
| `PH-DM-INDEX-PUBLICATION` | Report the conflicting GraphQL field, key slot or enum name and show the explicit mapping that resolves it. |
| `PH-DM-INDEX-NAME` or `PH-DM-INDEX-EXPORT` | Locate duplicate, reserved, orphaned or missing names. Show the source, expected named export and package entry. |
| `PH-DM-INDEX-CYCLE` | Show the shortest deterministic dependency cycle and the edge to remove. |
| `PH-DM-INDEX-IDENTITY` | Show a missing, unstable or duplicate item identity and both fixture paths when known. |
| `PH-DM-INDEX-INPUT` | Identify a missing required input, incorrect codec or incoherent revision in a supplied fixture. |
| `PH-DM-INDEX-SELECTOR` or `PH-DM-INDEX-REVISION` | Point to the capture, return shape, dependency or conflicting revision and its baseline. |
| `PH-DM-INDEX-CAPABILITY` or `PH-DM-INDEX-LIMIT` | Identify the required evaluator, access path, codec or budget and the unsupported declaration. |
| `PH-DM-INDEX-BINDING` | Name the unresolved host policy, route or publication in an authorized configuration report. |
| `PH-DM-INDEX-COMPATIBILITY` | Identify the incompatible signature, baseline or uncovered consumer. Offer a versioned replacement. |
| `PH-DM-INDEX-COVERAGE` (warning) | Compare consecutive versions and declared source sets. Identify a dropped lookup, latest-alias change or unrepresented known version. Show the pinned coverage. |
| `PH-DM-INDEX-OVERLAP` (warning) | Name an existing equivalent handle or a [proven prefix](./model-indexes.md#choosing-the-lookup). Compare normalized semantics excluding names, with all access restrictions intact. |

Register diagnostics with the [definition catalog](../../../packages/shared/definition/model/diagnostic-codes.ts). Every rejected construct must map to one stable primary code, an exact path and an actionable repair. Use `PH-DM-INDEX-REFERENCE` for an unresolved declaration helper, `PH-DM-INDEX-EXPRESSION` for prohibited Kysely assertions and `PH-DM-INDEX-ACCESS` for invalid restriction paths. An unproven optional optimization warrants no warning. A missing **required** arm or an exported plan that cannot be served is an error.

For `key: [todo.completed, todo.titel]`, report a repair at the second component. Use the existing diagnostic structure.

```json
{
	"code": "PH-DM-INDEX-PATH",
	"severity": "error",
	"phase": "definition",
	"source": { "specifier": "./document-models/todo/v2/index.ts", "exportPath": ["todoV2"] },
	"definition": { "kind": "document-model", "key": "test/todo", "version": 2 },
	"path": ["version", "indexes", "byCompletion", "key", 1],
	"message": "TodoItem has no field named titel.",
	"expected": "A scalar field of TodoItem",
	"received": "titel",
	"repair": "Use title. The other fields are completed and id."
}
```

Use [`DefinitionDiagnostic`](../../../packages/shared/document-model/definition-types.ts). `path` is a structured declaration path with zero-based indices. `source` locates the authored module. Use `related` for the other side of a conflict. For a package plan use `definition.kind: "package"` and `path: ["indexes", name, …]`. Render source spans from the build's location map. Never parse filenames from the message. Keep the human repair sentence here distinct from runtime actions.

## Debugging a missing hit

Suppose item `a` is missing from the [open Todo query](../document-model-indexes.md#read-the-open-items). Use `handle` and `options` from the [offline explanation](#offline-preview-and-explanation). Keep the branch, container, caller and original proof fixed. If the original read returned `INDEX_DENIED`, stop live diagnosis. The author can still verify the offline package.

| Who | Check | What to do with the result |
| --- | --- | --- |
| Author | `ph model check --json`, then `ph model inspect --json` | Find the exact ID and export, compare `catalogDigest` and inspect `coverage`. Fix `PH-DM-INDEX-EXPORT` locally. A missing export can look identical to a denied plan at runtime. |
| Reader | `await client.read.queryIndex(handle, { ...options, consistency: "complete", failOnProjectionError: true })` | For a decision across pages request a snapshot from page one. A newly present row is consistent with pending work. A failure follows the action table. Check all relevant pages before declaring a miss. |
| Reader | `await client.read.explainIndex(handle, options, { documentId: "d1" })` | Confirm `binding: "matched"` or handle a mismatch. A visible duplicate can return `failure: { code: "PH-DM-INDEX-IDENTITY", repair: "correctInput" }`. A null failure proves nothing about source existence. |
| Author | `await explainIndex(handle, options)`, then `await previewIndex(handle, fixture)` | Expect Boolean `false` in `normalized.prefix` and two open entries. A skip names the path. A duplicate invalidates this contribution. Test a corrected synthetic fixture. Never fetch a hidden document for preview. |
| Authorized source owner | Compare known inputs with the declared domain | Verify v2, `main`, global seed, approved fields and current access. For scoped plans check drive, folder, traversal and membership. The owner may inspect only what their own ordinary reads disclose. |
| Operator | `await indexAdmin.status(handle)` | Check generation and `blockedBy`. Unverified producer evidence can suppress eventual hits. Correct the evidence or source, then retry the specific authorized `workRef` if needed. Escalate to rebuild only for a generation problem. |

Rerun the original read after repair. Confirm the expected hit and the disappearance of the old key. An operator's successful action alone cannot establish either.
