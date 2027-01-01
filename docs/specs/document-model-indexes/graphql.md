# GraphQL publication and migration

[Document model indexes](../document-model-indexes.md) · [Host configuration](./authorization.md#bind-the-first-remote-route) · [SDL and operation](#generated-graphql-contract) · [Migrate a list](#migration-example) · [Remove the helper](#migration-and-removal-gates)

## GraphQL publication through Subgraph

Publish a managed index through the standard [`Subgraph.getSchema`](../../../packages/reactor-api/src/graphql/subgraph-class/subgraph.ts) API. Add `schema.indexQueries` to the existing [entry builders](../../../packages/shared/definition/subgraph/entries.ts) and [types](../../../packages/shared/definition/subgraph/types.ts). It expands to typed entries for one query container, its fields, and their checked bindings. The [compiler](../../../packages/reactor-api/src/graphql/subgraph-class/compile.ts) generates the schema and the host binds request-scoped reads. No separate subgraph class factory, hand-written SDL, SQL, or call to `restrict` is needed.

```ts
import { Subgraph, type SchemaBuilder, type SubgraphSchemaEntry } from "@powerhousedao/reactor-api"
import { invoicesByCountry, revenue } from "../../indexes/index.js"

export class Billing extends Subgraph {
	static override readonly subgraphName = "billing"

	static override getSchema(
		schema: SchemaBuilder<Billing>,
	): readonly SubgraphSchemaEntry<Billing>[] {
		return [
			...schema.indexQueries("billing", {
				typeName: "BillingQueries",
				scope: { drive: "driveId" },
				fields: {
					invoices: { index: invoicesByCountry },
					revenue: { index: revenue, audience: "billing.finance" },
					version: { public: true, constant: "1" },
				},
			}),
		]
	}
}
```

The example declares `Query.billing`. Its two data fields require `driveId`. The version field reads a constant and inherits no drive argument. Infer row type, query input, enum domain, result shape and minimum permissions from each handle.

Before loading `Billing`, [bind the routes and resolve the audience](./authorization.md#bind-the-first-remote-route). Registration checks the whole class. An unresolved `billing.finance` prevents registration even if the host only approves `BillingQueries.invoices`. To offer just that lookup without a finance policy, omit the `revenue` declaration as well as its route.

Only the finance audience sees `revenue` on this route. The [revenue plan](./package-indexes.md#aggregates-and-facets) has no audience of its own, so a separately admitted direct caller can still compute totals from their readable invoices and customers. Add the audience to the plan's `access` to restrict both uses.

`scope` maps the plan's container slots to GraphQL arguments. The container-level mapping supplies the default for each data field. A field can supply its own complete mapping. For example, publish the cross-drive report with `scope: { drive: "driveId", sources: { customer: { drive: "customerDriveId" } } }` on that field. Map every required slot exactly once. Optional filters such as a folder may be omitted. Reject undeclared slots, omitted obligations and alias changes at compilation. Include the mapping in the publication signature. To add a drive filter to an unscoped plan, declare a scoped plan with its own digest and membership dependencies.

Generate typed page results by default. For an existing GraphQL contract, support explicit field, argument, type and output mappings using ordinary typed schema entries. Require a checked mapping for each required argument, including defaults and nullability. Custom output mappers operate on authorized results. Further reads must use request-bound clients. No binding exposes the underlying store.

Each exposed field has exactly one checked binding. Reject duplicate or missing handlers, undeclared access, stale handles, ambiguous fields, incompatible outputs, missing required scope arguments, conflicting enums, and unbounded page requests. Validate aliases, fragments, directives, and nested data resolvers against the executable schema. Apply budgets across the operation. Use the existing [subgraph admission checks](../../../packages/reactor-api/src/graphql/subgraph-class/admission.ts) at registration, construction, and setup, including when packages use different copies of Reactor API. Refuse unsupported bindings before serving traffic. Package installation alone creates no public fields.

### Generated GraphQL contract

Generate the schema from the packed result signature and publication binding. Use input and output objects for heterogeneous tuples. GraphQL lists have one element type and cannot describe `[boolean, string]` position by position.

| Part | Default wire mapping |
| --- | --- |
| Names | Prefix field-specific types with `<containerType>_<field>_`. Use `k0`, `k1` and so on for model keys, including computed and repeated leaf names. Package keys use selected aliases in key order. A field may set `keyNames: ["completed", "title"]` with exactly one distinct valid GraphQL name per component. Use the same names in inputs and hits. |
| Equality and prefix | `eq` requires every position, including an explicit member for a nullable key. `prefix` accepts only a contiguous leading sequence. Read **field presence** after coercion, independent of input object order. `{}` is the empty prefix. A missing member never substitutes for a null member. |
| Range | `range` contains exactly one named component matching the first position after the prefix. Its object contains the typed bounds. For `byCompletion`, `prefix: { k0: false }, range: { k1: { gte: "M" } }` maps to `prefix: [false], range: { gte: "M" }`. Reject holes, duplicate constraints, null wrappers and null members outside an indexed null bucket. |
| Values | Use `String` for string IDs to prevent numeric coercion, signed `Int`, finite `Float`, `Boolean` and exact string codecs for instants, wide integers and decimals. Name enums `<prefix>Enum_<declaredName>`. Preserve exact symbols, domain identity and comparison metadata in the manifest. Require explicit naming on a collision. Only declared list parameters use GraphQL list coercion. Validate size and element domains after coercion. |
| Results | Emit the fields of the declared hit kind only. Omit an empty key or payload object from SDL. Reconstitute the empty tuple for an ungrouped aggregate. Omit its key constraints. Include `arm: Int!` on `unionAll` hits and use a typed object per distinct hit shape with a stable discriminator. Keep item identity scalar or encode its checked tuple as a fixed-length string list. Never expose internal provenance as a tie-breaker. |
| Search | Ranked pages take a required `search` input. Text uses `text` and `mode` (`terms`, `phrase` or `prefix`). Spatial uses `nearest`, `box`, `intersection` or `center` and `radius`. Vector takes `vector` or approved `text` with optional `model`, `revision` and `metric`. The outer input alone can name `externalProcessing`. Spatial hits expose `distance: Float!`. Other ranked hits expose `score: Float!`. |
| Hybrid | Supply `channels` as an input object. Use `c0`, `c1` and so on for the heterogeneous channel positions. A bounded plan requires `bounded: true`. Request `ranking { guarantee fusion depths }` on the page. Depths preserve channel order. |
| History | A historical page takes a required `cut`. Supply `{ kind: snapshot, snapshot: "approved-cut" }` or `{ kind: streams, streams: [...] }`. A stream has `source`, `documentId`, `branch`, `scope`, `through` and `evidence`. The `through` scalar is a Float to carry wide ordinals. Only safe integers from −1 up are valid. The host must certify the cut. |
| Page and controls | Use `nextCursor: String` with null only on exhaustion. Map direction and consistency symbols to the client's lowercase values. Send the opaque [write proof](./queries.md#read-after-write) as `consistencyToken`. Bind cancellation to the request. Missing options use the query defaults. Validate a supplied limit or timeout as a positive bounded integer. |

For example, a bounded page over text and vector channels can request the scoring details directly.

```graphql
query FindNotes {
  notes {
    combined(search: {
      channels: { c0: { text: "release", mode: terms }, c1: { vector: [1, 0] } }
      bounded: true
    }, limit: 10) {
      results { documentId score }
      ranking { guarantee fusion depths }
      coverage partial nextCursor
    }
  }
}
```

Use generated pages for ranked or historical plans. A legacy list binding cannot carry the required scoring or cut contract. See [specialized requests and provider choices](./specialized.md#reading-a-vector-index-with-text).

Choose durable key names before first publication. Inside `getSchema` for the risk subgraph use the following binding. The container name determines `Query.risk` and `keyNames` maps the enum position to `level` everywhere.

```ts
return [
	...schema.indexQueries("risk", {
		typeName: "RiskQueries",
		fields: {
			risky: { index: InvoiceV1.indexes.byRiskLevel, keyNames: ["level"] },
		},
	}),
]
```

The isolated contract below has one definition of each shared control enum. A scoped publication adds the required container arguments. A report adds its typed `params` input.

```graphql
type Query { risk: RiskQueries! }

enum IndexDirection { ASC DESC }
enum IndexCoverage { EVENTUAL COMPLETE }
enum RiskQueries_risky_Enum_RiskLevel { HIGHER LOW }

input RiskQueries_risky_Eq { level: RiskQueries_risky_Enum_RiskLevel! }
input RiskQueries_risky_Prefix { level: RiskQueries_risky_Enum_RiskLevel }
input RiskQueries_risky_Range { level: RiskQueries_risky_Bounds_level }
input RiskQueries_risky_Bounds_level {
  gt: RiskQueries_risky_Enum_RiskLevel
  gte: RiskQueries_risky_Enum_RiskLevel
  lt: RiskQueries_risky_Enum_RiskLevel
  lte: RiskQueries_risky_Enum_RiskLevel
}

type RiskQueries {
  risky(
    eq: RiskQueries_risky_Eq
    prefix: RiskQueries_risky_Prefix
    range: RiskQueries_risky_Range
    direction: IndexDirection
    branch: String
    consistency: IndexCoverage
    snapshot: Boolean
    failOnProjectionError: Boolean
    limit: Int
    cursor: String
    consistencyToken: String
    timeoutMs: Int
  ): RiskQueries_risky_Page!
}

type RiskQueries_risky_Key { level: RiskQueries_risky_Enum_RiskLevel! }
type RiskQueries_risky_Hit {
  documentId: String!
  branch: String!
  key: RiskQueries_risky_Key!
}
type RiskQueries_risky_Page {
  results: [RiskQueries_risky_Hit!]!
  coverage: IndexCoverage!
  partial: Boolean!
  nextCursor: String
}
```

Run this operation unchanged through Apollo, stitching, Mercurius and the workflow adapter.

```graphql
query HighRisk($after: String) {
  risk {
    risky(eq: { level: HIGHER }, consistency: COMPLETE,
          failOnProjectionError: true, limit: 25, cursor: $after) {
      results { documentId branch key { level } }
      coverage partial nextCursor
    }
  }
}
```

Omit `after` on the first request and pass only a nonempty returned cursor on continuation. Treat a null cursor as no cursor. Reject explicit null for the other controls and tuple wrappers. Never infer a complete or non-partial result from a GraphQL selection missing its metadata. Generated clients and authoritative workflows must select the required fields. A custom legacy list instead enforces the [strict server contract](#migration-example).

Bind the generated names, enum mappings, control codecs, defaults and nullability into the publication signature. Generate from the checked package alone, with deterministic order and no dependence on registration order. Compare canonical SDL before gateway composition. A wire-only rename changes that signature and requires a compatible route or operation migration. It cannot silently rename a field on a persisted operation or force a data rebuild.

### GraphQL discovery and execution

The [stitching](../../../packages/reactor-api/src/graphql/gateway/adapter-gateway-stitching.ts), [Apollo](../../../packages/reactor-api/src/graphql/gateway/adapter-gateway-apollo.ts) and [Mercurius](../../../packages/reactor-api/src/graphql/gateway/adapter-gateway-mercurius.ts) gateways support introspection. GraphQL validates an operation before calling a resolver. A check inside `billing.revenue` alone would disclose its arguments and result type to a caller outside its audience.

1. **Select the schema before validation.** Authenticate at ingress and select an executable schema for the caller's admitted publications. Include authorized fields, prune empty containers and unreachable types, and retain shared definitions only to the extent independently discoverable. If no query root survives, deny the route before validation. Apply the same view to direct subgraphs, composed endpoints, in-process execution, introspection, suggestions and generated discovery. Keep unfiltered composition SDL, federation service fields and alternate entity paths behind equivalent admission. Refuse the publication on a route that cannot enforce this boundary.
2. **Validate against that view.** Never consult a hidden field to decide how to format an error. For an unknown or excluded query coordinate, return one uniform request-level `INDEX_DENIED` with no execution path, secondary validation errors or suggestions. Classify unresolved root fields identically across the shared endpoint, including a fully pruned container. Scope this behavior to endpoints serving managed fields. Use a separate route when an existing endpoint must preserve detailed unknown-field errors. Check the entire document, including aliases, fragments and skipped selections. A type absent from the schema behaves like any other missing type, including `__type` returning null. Errors confined to a discoverable signature follow the [managed input error mapping](./queries.md#error-fidelity-across-hosts). Keep syntax errors independent of the catalog.
3. **Bind cached operations to admission.** Partition validation, persisted-operation approval and execution plans by route, schema revision and effective audience. A persisted ID can retrieve query text only. Recheck admission and validate against the current view on every use or prove an exact cache match. Revalidate on policy or audience change, including before subscription delivery. Never reuse a privileged validation result after revocation.
4. **Authorize execution separately.** After coercion and signature-only validation, including checks for prefix holes and null placement, verify all required containers, then the plan and every contributing input. Apply normal response paths and null bubbling to execution errors. An admitted field does not disappear from introspection merely because a drive is hidden. A drive denial reveals no runtime plan details.

### Startup and live package changes

- Check the package entry the host loads. A typed class declared directly in `subgraphs/index.ts` and a class exported from a subdirectory must produce the same checked bindings for the same schema. Verify the packaged module against that check.
- Follow the imported files of each linked project, including helpers outside the entry directory. Associate a physical edit with each affected package alias, reload from the physical project root and refresh the dependency list only after a successful import. A removed import must stop triggering reloads. A missing file must still be watched for restoration.
- Verify the whole packaged publication at registration, construction and setup. Pin each approved coordinate separately to its container, field, arguments, reachable types, binding, audience and installed plan identity including the digest. Use that identity for cursor continuity. Adding an independent resolver cannot change an approval. If a route fails startup validation, stop the listeners, release services and close the database before reporting the original error. The host can then retry with the corrected configuration on the same port and store.
- Validate the full next set of package index contributions before replacing any of them. Preserve the last good set on conflict, including contributions from another source under the same package name. Reconcile changes made during startup against the exact package snapshot registered by the host.
- Keep the last good handler when a save fails to load or an exported replacement class fails validation. A valid edit that omits the class, including an empty entry, deliberately unmounts it. Removing the package also unmounts it. Always apply the current admission rules to retained handlers.

- Accept either order of model and subgraph notifications. Retry a well-formed class waiting for a compatible installed index when the models change, even on hosts that disable generated document model subgraphs. Remove pending entries on uninstall. Suspend the mismatched coordinate and identify it in the host log. Allow ordinary resolver edits and retain unaffected approvals while a managed coordinate awaits approval. Hide empty containers and types no longer reachable in the caller’s view. Restore the approved binding on rollback or require a reviewed host restart to bind a changed signature or digest.
- Retain the mounted typed class by package and static name when an edit fails validation, construction, setup or handler preparation. A failed edit cannot consume an approval or suspend an unchanged binding. Continue to enforce live model, route and authorization changes independently of that edit. A valid edit may remove a field while updating ordinary resolvers. Keep the prior approval pinned for exact rollback and reject a fresh boot whose routes still name a missing field.
- Require one class per subgraph name in a package. Reject a duplicate before removing any of that package’s existing entries. During `onSetup`, a lookup by name can see an earlier sibling staged in the same update. If that sibling fails the handoff, roll back any setup that captured it, including transitive dependencies. Other requests see the previous mounted set until the swap.
- Hand off each exclusive resource in hook order. Run the outgoing `onDisconnect` before the incoming `onSetup`. If setup fails, disconnect the candidate and restore the previous instance's hooks. For a batch, decide every route and install the accepted siblings before running any restored setup hooks. Reconnect in package order so a retry sees the final sibling instance even after a route conflict. If restoration fails too, unmount the instance and report the failure. Release the final package hooks during bounded host shutdown.
- Treat the webhook handler registered by a subgraph as a route owned by that instance. Keep serving the prior handler while setup is pending. Change or release the handler with the rest of the route batch. Never overwrite a processor's live registration during the handoff. Removing a handler keeps its durable endpoint records, so a later installation under the same name can resume the same URLs. A known endpoint with no handler returns 503. Package unload removes every handler in that namespace. Creating or revoking an endpoint, or delivering a webhook that was already admitted, is a separate action.
- Track HTTP routes by instance from construction through teardown. Cover field initializers, both subgraph APIs, callbacks that run after setup and handles disposed and re-registered at runtime. Stage changes until setup succeeds. Fence late callbacks from superseded hooks, including after a rollback restores the same instance. Allow a sibling to take a method and path only if its owner releases them in the same successful swap. Never take a processor's route. For the same instance, reject identical method sets on a path. If different sets overlap, use the last registration for each method and reveal the prior one when the override is disposed.
- Prepare a compatible package replacement while the old handler serves requests. Switch mounts in one turn only after preparation succeeds. Reopen changed modules after the watcher coalesces rapid saves, including helpers read by another loader during the burst. Rebuild the handler even if only the resolver body changed. Retire a replaced handler when its last route and outstanding request finish. Release superseded builds and cancel queued updates on shutdown.
- Complete subscriptions when their source or gateway shuts down. On a gateway stop, refuse new streams, close WebSockets and end SSE on both the direct and merged paths. Leave ordinary admitted HTTP reads to drain. A caller that supplied the Reactor still owns it. If the Reactor stops first, finish the active index stream without reporting a permission change. Actual loss of admission while serving still follows the [release rules](./authorization.md#release-and-permission-changes).
- At package replacement, end only the streams using the retiring fields. Count requests still authenticating and subscriptions still opening. A delayed producer belongs to its original mount even after that path reopens. Complete its client promptly and close the late iterator once without publishing its first value. A pending `next()` cannot hold the transport open indefinitely.
- During gateway composition, keep validated ordinary operations and unchanged managed reads available, including in-flight reads. Check every selected managed coordinate across aliases and fragments. Require the full current view for introspection and validation errors. Mount checked package endpoints before scheduling the merged schema refresh. Check a pending selection against the admitted fields and live schemas, including ordinary fields from other subgraphs. A new ordinary field can account for an unresolved selection only if a mounted schema exposes it to this caller. Never substitute an ordinary field for a hidden managed binding. Use `INDEX_BUILDING` with `retryRead` for a temporary schema mismatch, preserve `INDEX_DENIED` for lost admission and [check the outcome](./authorization.md#release-and-permission-changes) if a write might have executed. Serialize swaps, discard superseded retries and repeat admission checks before releasing managed data.
- If a field is absent from the composed schema, check whether a newly mounted winner supplies it. Verify the whole selection, including siblings already served, aliases, fragment bodies and descendants hidden by a missing container. Return `INDEX_BUILDING` only for an admitted read. Return `INDEX_DENIED` for an unknown, removed or unapproved field. If the mount changes during admission, check the replacement once. Repeated turnover returns `INDEX_UNAVAILABLE`. Never execute the read or serve introspection from this provisional view.

## Replacing defineIndexSubgraph

**Remove `defineIndexSubgraph` as part of this feature.** The final runtime has one GraphQL authoring path. It has no forwarding alias, compatibility wrapper, special registration marker, or fallback that serves an old handler. An existing consumer can keep its GraphQL operation when its migrated schema preserves the wire contract. Its package source must migrate.

The retired helper checked query-container coverage and passed `args`, `ctx`, `db`, `scope`, `access`, and `restrict` to a handler. The handler chose which SQL queries used the host filter. The [managed executor](../../../packages/reactor-api/src/graphql/indexes/execute.ts) now applies the [route and source policy](../../../packages/reactor-api/src/graphql/indexes/authorization.ts). Declaring `derived` alone cannot prove that a handler filters before aggregation. During migration capture effective endpoint audiences, session requirements and container policies with the wire mapping. Require the host to approve any newly reachable route. A schema match alone cannot establish authorization parity.

| Existing feature | Required replacement |
| --- | --- |
| `name`, `typeDefs`, query containers, custom resolvers | Preserve subgraph name and GraphQL coordinates through `Subgraph` entries. Map object, enum, argument, and root resolvers through the standard compiler. Validate generated SDL against the prior public schema. |
| `index(driveId, relationalDb)` and `scope.drive` | Bind the named scope argument and verify container access and membership before reading. Port storage queries to model or package plans. For existing custom storage, require an approved source adapter with per-contribution provenance. |
| `rows: "document"`, `column`, and qualified overrides | Infer the root and every contributor from the plan. Explicit table mappings identify all source keys and scopes. An alias cannot remove a dependency. |
| `rows: "derived"` | Authorize contributions before counts, totals, grouping, ranking, and facets. An old precomputed total without recoverable inputs must be rebuilt from source. |
| `passWhen` | Declare a typed structural variant owned by an authorized container, such as a folder. Verify its origin. A document cannot label itself exempt. The existing [filter](../../../packages/reactor-api/src/services/readable-documents.ts) can preserve matching rows even under `none`. The replacement always requires a positive container check first. |
| `public: true` | Allow host-approved constants and non-document metadata only. Reject any dependency on document data, even a Boolean, count, error, cursor, or response shape. Preserve host-level endpoint restrictions. |
| `access.fields`, `queries`, and `assertIndexAccessComplete` | Compile coverage from the binding map. Require exactly one binding for each exposed field, including custom fields. Check the final schema and authorization dependencies before admission. |
| `restrict`, raw `db`, and custom SQL | The new `query({ db })` builds a plan at definition time. It never receives the old drive database, raw arguments or caller identity. Replace handler discretion with the shared authorized engine. Re-express business logic as a checked plan, a pure mapper, or a registered adapter. Reject a conversion that cannot prove the lineage of each contribution. |

### Migration example

Start with a drive-scoped list that has a known source. In this example the legacy table contains one row per `test/todo@2` document on `main` with a non-null list title. The table covers all descendants, deduplicates documents reached through multiple paths and sorts text by UTF-8 bytes. These facts must come from the old producer and its fixtures. A field name alone proves none of them.

**Before.** Compile this fixture against the prior release only.

```ts
import { defineIndexSubgraph } from "@powerhousedao/reactor-api"
import type { IRelationalQueryBuilder } from "@powerhousedao/shared/processors"
import { parse } from "graphql"

type Tables = { lists: { document_id: string, title: string } }

export const Lists = defineIndexSubgraph<IRelationalQueryBuilder<Tables>>({
	name: "lists",
	typeDefs: parse(`
		type Row { id: String!, title: String! }
		type ListQueries { lists(driveId: String!, limit: Int! = 25): [Row!]! }
		type Query { todo: ListQueries! }
	`),
	index: (driveId, db) => db.queryNamespace<Tables>(`lists-${driveId}`),
	access: {
		scope: { drive: "driveId" },
		fields: { "ListQueries.lists": { rows: "document", column: "document_id" } },
	},
	resolvers: { Query: { todo: () => ({}) } },
	queries: {
		"ListQueries.lists": ({ args, db, restrict }) => {
			if (args.limit < 1 || args.limit > 100) throw new Error("Invalid limit")
			return restrict(db.selectFrom("lists"))
				.select(["document_id as id", "title"])
				.orderBy("title").orderBy("document_id").limit(args.limit).execute()
		},
	},
})
```

**After.** Add `byDriveTitle` to the existing Todo v2 callback. Keep `byTitle` unchanged for unscoped callers. The migration must account for the scope at the plan level.

```ts
indexes: ({ doc, index }) => ({
	byDriveTitle: index(doc.state.global.title).access({
		scope: "drive",
		require: "read",
		traversal: "descendants",
	}),
})
```

In `subgraphs/lists/index.ts` keep the exported name and use a checked list mapping.

```ts
import { Subgraph, type SchemaBuilder, type SubgraphSchemaEntry } from "@powerhousedao/reactor-api"
import { ph } from "document-model"
import { TodoV2 } from "../../document-models/todo/index.js"

const Row = ph.object("Row", {
	fields: { id: ph.String({ required: true }), title: ph.String({ required: true }) },
})

export class Lists extends Subgraph {
	static override readonly subgraphName = "lists"

	static override getSchema(
		schema: SchemaBuilder<Lists>,
	): readonly SubgraphSchemaEntry<Lists>[] {
		return [
			...schema.indexQueries("todo", {
				typeName: "ListQueries",
				scope: { drive: "driveId" },
				fields: {
					lists: {
						index: TodoV2.indexes.byDriveTitle,
						args: {
							driveId: ph.String({ required: true }),
							limit: ph.Int({ required: true, defaultValue: 25 }),
						},
						type: ph.list(ph.ref(Row, { required: true }), { required: true }),
						list: {
							limit: { argument: "limit", max: 100 },
							map: hit => ({ id: hit.documentId, title: hit.key[0] }),
						},
					},
				},
			}),
		]
	}
}
```

The `list` binding replaces the generated page arguments and return type for this field. It enforces `consistency: "complete"` and `failOnProjectionError: true` server-side. The caller cannot switch either off. `args` preserves GraphQL names, nullability and defaults. Bind each argument exactly once through `scope`, `list.limit` or an explicit mapping to a typed query input. Reject missing or unused arguments. The positive limit is measured in visible hits. A host page maximum below 100 requires internal snapshot pagination. An out-of-contract count returns `INDEX_INVALID_QUERY`. Use the same validated mapping on every page.

Infer `map` from the handle and `type`. Run it once per authorized hit, in order. Require a synchronous, pure projection of declared output fields, with no extra reads, filtering or reordering. Validate the result before release. A runtime mapping error fails the field with `INDEX_EVALUATION_FAILED`. A static mismatch gives `PH-DM-INDEX-PUBLICATION`. Use ordinary request-bound entries for additional field resolvers. Include the mapping and its dependencies in the publication signature. Keep publication changes separate from the projection digest.

The host adds `{ "kind": "graphql", "fields": [["lists", "ListQueries.lists"]] }` to [`indexes.routes`](./authorization.md#bind-the-first-remote-route) for the intended tenant and endpoint. The compiler includes the necessary container. A workflow using the existing `reactor.query` GraphQL operation uses this same binding and the run's caller checks. A workflow calling `queryIndex` directly requires a separate `workflow` entry. Never grant both implicitly.

Run this original operation unchanged. With a hidden earlier row and two visible equal titles, `limit: 1` must return the visible row with the smaller document ID. Omitting `first` exercises the field default. Also test explicit null, zero, 101, a failed projection and a permission change between internal pages.

```graphql
query Lists($drive: String!, $first: Int) {
  todo { lists(driveId: $drive, limit: $first) { id title } }
}
```

### Mapping the MailQueries fixture

Run this example on a separate host from the [Lists migration](#migration-example). Both legacy schemas own a type named `Row`. Lists returns `id` and `title`, while Mail returns only `id`. A direct query can succeed even when the gateway excludes that subgraph from the combined schema. To serve both together, give the types distinct names, review the public schema change with clients that use fragments or `__typename`, and rerun the contract checks on both endpoints.

Use the [MailQueries fixture](../../../packages/reactor-api/test/index-subgraph.test.ts) as the refusal case. Preserve `Query.mail`, the `MailQueries` type, and the existing result nullability. The fixture records query-builder calls. It does not identify a real source model, so a converter needs additional source mappings before it can produce a working data plan.

| Field | Conversion and proof |
| --- | --- |
| `messages(driveId, limit)` | Bind the message plan to the drive, apply the requested limit to visible messages and enforce the strict list contract below. Preserve defaults and ordering. |
| `accounts(driveId)` | Resolve the handler's `account_id` override and underlying contributions. Map the folder exception to a verified container-owned structure. A refused drive yields no folders. Refuse automatic conversion if only the string `kind = folder` is known. |
| `version` | Bind an explicit public constant after verifying independence from document data. An existing `public` label alone supplies no such proof. |

**Legacy list contract.** A list cannot represent page coverage, partial status or continuation. Require complete reads with `failOnProjectionError: true`. An explicit limit permits exactly that visible prefix or fewer when exhausted. Honor documented defaults and validate null, zero and out-of-range behavior against the old contract. An unbounded list requires proof of a finite supported bound and exhaustion. Use a [private snapshot](../../../packages/reactor/src/indexes/client.ts) through final delivery, including when a list is empty. The [list reader](../../../packages/reactor-api/src/graphql/indexes/execute.ts) copies the visible prefix in windows of at most the host page size. Each pass checks the full snapshot once, including inputs outside the prefix. A smaller page size must not multiply permission checks. Verify access again before release. Ordinary edits preserve the original answer. A change in access can require a new decision for the whole list. This reservation counts against the host’s memory and position limits and leaves the reader’s public cursor quota available. Refuse conversion if completeness is unprovable. Never truncate silently, erase a partial flag or turn a failed page into `[]`.

A successful empty `messages` response may coexist with `version: "1"`. On failure propagate a safe GraphQL error with its response path. Respect non-null bubbling through `[Row!]!` and `MailQueries!` even when it nulls the operation's data and removes the sibling version. Preserving that sibling during failure requires an explicit wire change. Test the original persisted operation through the workflow path.

If a package supplies the missing proof, it can use the following binding. This **illustrative mapping** assumes two checked, drive-scoped plans keyed by a required string ID. It also assumes a proven maximum of 100 messages and 50 accounts per drive. These bounds and omission rules cannot be inferred from the fixture. Without evidence, refuse the conversion.

In this illustration each Message v1 or Account v1 document contributes one canonical ID, and the account list includes one row per permitted folder. Verify that derivation against the old producer. An actual derived account requiring more contributors must name and authorize all of them. The order here is ascending ID, then arm for coincident IDs. In `indexes/index.ts` declare both sources.

```ts
import { defineIndex, from } from "document-model"
import { AccountV1 } from "../document-models/account/index.js"
import { MessageV1 } from "../document-models/message/index.js"

export const messages = defineIndex({
	name: "messages",
	access: { scope: "drive", require: "read", traversal: "descendants" },
	sources: { message: MessageV1 },
	query: ({ db }) => db.selectFrom("message").select("message.$id as id"),
	key: ["id"],
})

export const accounts = defineIndex({
	name: "accounts",
	access: { scope: "drive", require: "read", traversal: "descendants" },
	sources: {
		account: AccountV1,
		folder: from({ kind: "drive-folder", version: 1 }),
	},
	query: ({ db }) => db.selectFrom("account").select("account.$id as id")
		.unionAll(db.selectFrom("folder").select("folder.nodeId as id")),
	key: ["id"],
})
```

In `subgraphs/mail/index.ts` preserve the old coordinates. The host must approve each intended field, including `MailQueries.version`, as for `ListQueries.lists` above.

```ts
import { Subgraph, type SchemaBuilder, type SubgraphSchemaEntry } from "@powerhousedao/reactor-api"
import { ph } from "document-model"
import { messages, accounts } from "../../indexes/index.js"

const Row = ph.object("Row", { fields: { id: ph.String({ required: true }) } })
const rows = ph.list(ph.ref(Row, { required: true }), { required: true })
const driveId = ph.String({ required: true })

export class Mail extends Subgraph {
	static override readonly subgraphName = "mail"

	static override getSchema(
		schema: SchemaBuilder<Mail>,
	): readonly SubgraphSchemaEntry<Mail>[] {
		return [
			...schema.indexQueries("mail", {
				typeName: "MailQueries",
				scope: { drive: "driveId" },
				fields: {
					messages: {
						index: messages,
						args: { driveId, limit: ph.Int() },
						type: rows,
						list: {
							limit: { argument: "limit", max: 100, omitted: "all", null: "all" },
							map: hit => ({ id: hit.key[0] }),
						},
					},
					accounts: {
						index: accounts,
						args: { driveId },
						type: rows,
						list: { limit: { all: true, max: 50 }, map: hit => ({ id: hit.key[0] }) },
					},
					version: { public: true, constant: "1" },
				},
			}),
		]
	}
}
```

`all` requires exhaustion. Read through a verified end or fail the field. The bound never authorizes truncation. For this illustration the old service accepts only positive supplied counts through 100 and treats an omitted or null count as all. A different contract needs its own checked mapping. Reject a missing null or omission rule when the argument permits it and has no applicable GraphQL default.

For `accounts` bind the `account_id` column to canonical account documents and the folder arm to the host's structural source. Each folder needs an internal identity `(drive, branch, "folder", nodeId)`, an authorized owning drive and an allowed path. Export only the mapped ID. Record both arms in the source proof. A handler checking `kind` on its own rows cannot supply that proof. The [container rules](./authorization.md#drive-branch-and-device-boundaries) apply even if the account arm is empty.

### Run and verify a migration

The **migration unit** is one package's complete set of legacy index subgraphs and the shared entries, declarations and exports needed to replace them. Analyze each field independently. Stage and validate the unit together. A selection that misses a required member can produce a preview only. A single unproven field prevents writes to the unit. Ordinary subgraphs outside that unit keep their normal migration behavior. An external package needs a migrated build from its owner.

Keep the existing [`--dry-run` spelling](../../../packages/shared/clis/args/migrate.ts). Add `--json` and optional `--index-mappings` to the subgraph migration mode. The following is the proposed automated path.

```sh
ph migrate --subgraphs --dry-run --json
ph migrate --subgraphs --dry-run --json --index-mappings ./migration/indexes.json
```

The optional file points to a reviewed candidate, its checked source bindings and the previous release's fixtures. Use ordinary `defineIndex` and `Subgraph` entries for custom logic. Keep candidate files outside discovery until the unit is applied. For example, a mapping for the first case can supply this input.

```json
{
	"formatVersion": 1,
	"subgraphs": [{
		"source": "./subgraphs/lists/index.ts",
		"candidate": "./migration/lists/index.ts",
		"fields": [{
			"coordinate": "ListQueries.lists",
			"plan": ["test/todo", 2, "byDriveTitle"],
			"columns": { "document_id": ["header", "id"], "title": ["state", "global", "title"] }
		}],
		"fixtures": "./migration/lists/parity.json"
	}]
}
```

Resolve paths relative to the package. Validate the staged candidate at its final import paths. The plan must already be declared or supplied in the reviewed changes. For structural variants add `variants` on the field with each arm's alias and registered source kind, for example `[{ "alias": "account", "source": "document" }, { "alias": "folder", "source": "drive-folder" }]`. Verify the adapter, allowed traversal, provenance and capture contract. A mapping supplies evidence to check. It cannot waive a check.

- **Parity input.** The versioned fixture file contains `formatVersion: 1`, the previous canonical `sdl` and `cases[]`. Each case records `operation`, `variables`, a synthetic `caller`, `sources` with membership and policy fixtures, and the previous `response` including errors. The package author supplies this file, using the prior release in isolation to record each operation and expected response. Check in the synthetic cases with the mapping. Validate the previous SDL and cases against that release. A source-only dry run can inventory handlers without fixtures, but cannot verify behavior. Replay cases through the staged schema and compare authorized results, ordering, nulls and error paths. Require reviewed, explicit expectations for stricter denials. Never use real credentials or production rows.
- **Report.** Write one JSON object with `kind: "powerhouse.index-migration"`, `formatVersion: 1`, `dryRun`, `status`, `planDigest`, `fields`, `parity`, a package-relative `diff` and `diagnostics`. Sort fields by source and coordinate. Each records `source`, `coordinate`, `status`, the proposed `plan` or public binding, `scope`, `columns` and `missingProof[]`. Field status is `convertible`, `needs-mapping`, `refused`, `converted` or `unchanged`. Reserve `converted` for a committed change. Missing proof values are `source`, `identity`, `scope`, `visibility`, `structure`, `order`, `bounds`, `mapping`, `schema`, `operations` or `selection`. For the original fixture expect `needs-mapping` for accounts with `structure` among the missing proofs. Bind `planDigest` to the package inputs, tool version, target paths, canonical proposed edits, mappings, fixtures and parity evidence. Exclude timestamps, run mode and render order.
- **Decision.** The closed status set is `ready`, `applied`, `unchanged`, `blocked` and `failed`. For every affected unit require `parity.schema` and `parity.operations` to both be `passed`. Either `failed` or `unverified`, any missing proof, incomplete selection or refusal means `blocked`, exit 1, with zero edits. Include the previous and candidate SDL and a diff by coordinate when available. A dry run with a fully verified change returns `ready`. A successful write returns `applied`. Use `unchanged` only after a complete inventory proves there is no change to make, with `parity: null` if no unit remains. These three outcomes exit 0. Configuration, I/O or execution failures give `failed` and exit 2, or stderr alone if reporting fails. Never parse the human diff to infer success.
- **Saving a preview.** Save the JSON output outside the package when possible. If PowerShell redirects the preview to a `.json` file inside the package, keep that file at its original path through apply. The CLI recognizes complete migration reports in UTF-8 (with or without BOM) or UTF-16 with BOM. When the shell creates an empty or BOM-only file before preview, apply can reconstruct that single placeholder for a saved `ready` report only if the entire recomputed plan matches `--expect-plan`. Other empty or malformed files are still inputs. Send the apply output outside the package so it creates no new inputs.
- **Staged imports.** The default load timeout is five minutes. Set `PH_INDEX_MIGRATION_TIMEOUT_MS` to an integer from 1 to 2147483647 to adjust it. A timeout reports `failed` and leaves the package unchanged. Check for stalled imports and repeat the preview before applying. This limit covers loading and checking the staged definitions. It does not cancel an active synchronous compiler call or limit the subsequent parity replay.
- **Apply.** Only an explicitly requested migration writes source. For automation, pass the digest from the authorized `ready` report with `ph migrate --subgraphs --json --index-mappings ./migration/indexes.json --expect-plan "$planDigest"`. The digest binds the proposed edits. It grants no authority. Recompute it and recheck parity against the same inputs before writing. A changed nonempty plan or missing expected digest in a managed JSON apply returns `blocked`. A verified no-op stays `unchanged` on repeat. Stage a recoverable unit, reject concurrent changes and restore on failure. Check the result against its [release baseline](./tooling.md#compare-a-release).

### Migration and removal gates

1. **Inventory consumers before loading packages.** Extend the [source classifier](../../../packages/codegen/src/utils/subgraph-dir-content.ts) to follow imports, aliases, namespace imports, re-exports, subclasses, and package entry points. Distinguish unrelated functions of the same name. Inventory exported types, the compiled package, existing GraphQL operations, workflow requests, and old tables. The repository's helper tests do not establish what outside packages use.
2. **Convert verifiable definitions.** Use [`ph migrate --subgraphs`](../../../clis/ph-cli/src/services/migrate-subgraphs.ts) and the [package migration procedure](#run-and-verify-a-migration). The [converter for a single class](../../../packages/codegen/src/codegen/subgraph-migration/subgraph-class.ts) refuses the removed helper because the [package checks](../../../clis/ph-cli/src/services/migrate-indexes/index.ts) need all its consumers and bindings. Stage static declarations whose sources, predicates, scope, output and visibility can be proven. Preserve exported class names and query names. Re-run the converter on the output and require no diff.
3. **Refuse unsafe rewrites.** For dynamic SQL, ambiguous columns, missing stable identities, unexplained public data, unprovable joins, or any unrepresentable ordering including collation, nulls or identity ties, leave the affected migration unit unchanged and exit nonzero. Report `PH-INDEX-MIGRATION-REQUIRED` with file, line, field, missing proof, and a specific replacement example. Never generate a permissive handler or advise that the host still serves the old package. Require a reviewed plan or adapter before updating the package. Validate its built artifact before replacing the installed version.
4. **Verify the external contract.** Capture the old schema and executable fixtures using the prior release in isolation. Build the replacement from authoritative data. Compare operation names, argument defaults, nullability, result order, pagination, errors, enum values, workflow calls, and caller-specific answers. Preserve permitted behavior. Document and test stricter denials separately. Never preserve a disclosure to obtain parity. A changed public contract requires an explicit migration note. Activate one owner per GraphQL coordinate after backfill and checks. Keep rollback data isolated from the new serving path.
5. **Delete the runtime API.** Remove the helper module, [GraphQL barrel export](../../../packages/reactor-api/src/graphql/index.ts), and [package exports](../../../packages/reactor-api/index.mts) of its helper, validator, and helper-only types. Remove `IndexRowShape`, `IndexFieldAccess`, `IndexAccess`, `IndexQuery`, `IndexQueryHandler`, and `IndexSubgraphDefinition` from that API. Delete the [`INDEX_SUBGRAPH` exemption](../../../packages/reactor-api/src/packages/legacy-authoring.ts). Reject prebuilt legacy classes during package admission, including a package bundling its own old runtime. Static migration detection and rejection diagnostics may recognize the retired form. They cannot authorize it.
6. **Retire unused plumbing.** Trace `indexAccess`, `readableFilter`, the [server projection lifecycle](../../../packages/reactor-api/src/server.ts), and [GraphQL manager injection](../../../packages/reactor-api/src/graphql/graphql-manager.ts). Remove helper-only wiring. Keep independently consumed permission services with their own contract. General processors and ordinary subgraphs remain supported. An index plan must operate without the removed helper or its processor database.
7. **Update every authoring surface.** Replace the [Devtools exemption](../../../packages/devtools/src/project/legacy.ts), CLI help and generated command references, scaffolding, SDK examples, and [Academy migration instructions](../../../apps/academy/docs-next/13-legacy-and-migration/03-legacy-subgraphs.md). Port the [helper tests](../../../packages/reactor-api/test/index-subgraph.test.ts), registration, cross-copy, migration, and warning tests to the new contract. Assert the removed symbols are absent from packed JavaScript and declarations. Old inputs must receive actionable failures.
8. **Release as a breaking change.** Follow the [breaking changes guide](../../BREAKING-CHANGES-GUIDE.md) and account for the migration gap in [ADR 0009](../../adr/0009-one-authoring-form-in-6-3.md). Verify the required prior warning and working migration path in release artifacts. Include the deprecation and migration work in this feature's release plan if missing. The feature's completion gate is the breaking release with the helper removed. Rollback means restoring a matched previous host and package set, never enabling a legacy code path in the new host.

### Deployment sequence

1. **Compatibility release.** Ship the additive writer protocol, version evidence, migration tooling, managed plans and `schema.indexQueries` with the required deprecation warning. The existing helper continues to serve its old packages only in this earlier release. Give the same GraphQL coordinate one serving owner. Stage managed queries privately. Keep their publication disabled until every writer supports capture, the storage fence is installed and reconciliation succeeds.
2. **Package cutover.** Build and compare the migrated package on compatible hosts. Provision and verify every approved field binding on the staged route before a strict complete canary through each intended end-to-end transport. Compare effective audiences with the old deployment. A local schema match alone cannot pass the canary. Switch routing atomically per public contract. During the rollback window keep the previous compatible deployment and its data recoverable and apply all purge obligations to it. Drain previous requests. Inventory every host and package before allowing the breaking release.
3. **Breaking release.** Roll between compatible writer generations with the migrated package already installed. Delete the helper and admission exemption in the breaking build. Never pair a helper-only package with that build. If there is no common supported host and package combination, stage a separate fleet, fence writers, synchronize through the cut and switch traffic as a unit. Roll back to a verified matched deployment with current permissions and erasure evidence. A writer downgrade below the enforced minimum requires withdrawing managed reads before downgrade and reconciling on return.
