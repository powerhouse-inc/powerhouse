# Package indexes across models

[Document model indexes](../document-model-indexes.md) · [Example models](./model-indexes.md#computed-and-partial-indexes) · [Join](#joins) · [Aggregate](#aggregates-and-facets) · [Read a page](./queries.md#query-contract)

Use `defineIndex` for a named package export. It composes versioned sources without importing one model into another. Model indexes and package indexes share one plan format, evaluator, query API, authorization policy, and lifecycle. Choose a union when each row has one independent source. Use a join when a row depends on another document. Group authorized contributions for totals.

Write package plans in `indexes/index.ts` or re-export them there by name. Import model entries directly. The build exposes a single `indexes` collection through `./document-models`. A consumer of the Todo package can use `import { indexes } from "todo-indexes/document-models"` and then `indexes.todosByItemTitle`. Registering a model's own `.indexes` requires no package entry. Keep client calls in application code.

## Virtual relations

For ordered queries use the following closed set of top-level `defineIndex` options. Each [specialized kind](./specialized.md#specialized-queries-and-data-sources) has its own checked additions and result order. Reject unknown options and settings that do not apply to the selected query.

| Option | Purpose |
| --- | --- |
| `name`, `sources`, `query`, `key` | Required for ordered queries. `kind` defaults to `"ordered"`. `key` lists selected output aliases. |
| `parameters`, `access`, `limits` | Typed query parameters, container and audience rules, and budget ceilings. Omission adds no caller arguments or plan-specific limits. |
| `order`, `result` | Component comparison options and an optional alias-to-descriptor map for ambiguous selections. Check declared descriptors against inferred semantics. |
| `cardinality`, `grain`, `measures` | Optional single-match assertions per joined alias, the row identity to count in a group and measure codecs by output alias. Require a grain when a join can multiply contributions. |
| `execution` | `"query"` by default. Use `"materialized"` for a proven, bounded candidate projection. |

Author the query with a restricted Kysely `selectFrom` builder. The source map supplies its entire database type. Bind a materialized version directly for its top-level global scalar fields. Bind `from(model, ({ doc, eb }) => ({ ... }))` for an explicit map of columns, including metadata, nested fields, local state or computed expressions. Expand each used binding to its full dependency set. Never evaluate unused columns. Each relation fixes its row domain before pruning columns. A direct model relation always requires eligible and readable global state, even for `countAll()`, `$id` alone or `exists`. For explicit `from` maps, the union of the roots named by the map defines eligibility and minimum read permissions, even if a query drops all columns. Declare a separate header-only map to count readable metadata without a domain seed. A handle preserves its upstream domain. Count only rows with document visibility, approved metadata access where applicable, known branch and version, and verified liveness. An alias cannot grant access to a restricted path.

- Every document relation has a reserved `$id` column for canonical document identity. A business field named `id` remains a domain value. Reject collisions with reserved names and require an explicit projection when necessary. Require qualified input references in multi-source queries. Reject ambiguous names, duplicate output aliases and `selectAll`. Keep internal identity and provenance separate from public columns.
- A named model index may supply a relation via `from(handle, hit => ({ ... }))`. An identified item carries `$itemId` for grain and identity in addition to the root `$id`. Bind its typed key, item identity and included payload, pin its exact digest and expand its dependencies transitively. Read unpaged individual contributions, preserving multiplicity. Reject cyclic dependencies and sources that supply only caller-specific totals, ranked pages or lossy summaries. Recompute dependent plans on upstream replacement or removal and include upstream generations in cutover and barriers.
- Return a synchronous select builder. Require explicit selections and stable output names. `key` lists selected aliases in tuple order. Remaining selected fields form `value`. A document-rooted row hit also carries the root document identity. A grouped hit uses the full group key. Only an ungrouped aggregate can have an empty key. Each such select produces at most one row, even inside a set operation. Infer codecs and enum identities from the resolved output, preserving outer-join nullability. Reject a missing key alias, an ungrouped scalar in a grouped selection, and incompatible signatures.
- Support projection, filters, equality joins with additional predicates, correlated `exists` and `not exists`, `unionAll`, `union`, `distinct`, grouping, aggregates and `having`. Bind existence subqueries recursively to declared aliases with an indexed correlation. Also support a [union of contributions](#grouping-before-or-after-a-union) as an aggregate source. Reject other subqueries, Cartesian products, user SQL, mutations, locks, arbitrary CTEs, windows, ordering, offsets and limits. Ordering and paging belong to the authorized query contract. An unsupported construct is a definition error with a specific rewrite or capability diagnostic.
- Lower each source to a typed contribution with a stable identity and access obligations. Apply visibility per alias before matching. Evaluate `on` before left-side fallback, `where` after fallback, then group, reduce, apply `having` and project. Apply distinct and set operations at their declared boundaries over visible rows. Preserve order of noncommuting operators. A filter on a nullable right column in `where` can eliminate a fallback row. The same filter in `on` can create one. Optimizations must preserve this distinction.

- For a registered structural source use `from({ kind: "drive-folder", version: 1 })`. This exact descriptor binds the host's [drive-node source](../../../packages/reactor/src/client/drive-nodes.ts). Require a declared drive slot and a branch-aware adapter with proven coverage, membership changes, replay and removal. Version 1 supplies one public column, `nodeId`, encoded as a canonical string. It has no document `$id`. Resolve the folder kind and allowed path from the owning container under the [folder rules](./authorization.md#drive-branch-and-device-boundaries). Deduplicate by `(drive, branch, "folder", nodeId)`. Bind no package callbacks, data flags or alternate storage names. An unsupported source version is a capability error. See the [account and folder union](./graphql.md#mapping-the-mailqueries-fixture).

The [inferred projection types](../../../packages/document-model/test/definition/compiler/relations/projection-types.test.ts) include null when an operand can be null. For example, `eb.fn("lower", ["customer.name"])` on the right of a left join can return null even if every customer has a name. `eb("i.qty", ">", 0)` returns a Boolean or null. `eb("i.qty", "is", null)` always returns a Boolean. Choose `nulls: "first"` or `nulls: "last"` to include the null bucket in a key. A computed aggregate with `key: []` has no document ID or branch, even when only `having` uses an aggregate.

For example, the following plan reuses the computed enum without copying its rule into another model. `hit` holds references to a verified contribution. The compiler resolves its tuple slots statically. An invoice that produces no risk key cannot match. A hidden customer removes the combination.

```ts
import { defineIndex, from } from "document-model"
import { CustomerV1 } from "../document-models/customer/index.js"
import { InvoiceV1 } from "../document-models/invoice/index.js"

export const riskByCountry = defineIndex({
	name: "riskByCountry",
	sources: {
		risk: from(InvoiceV1.indexes.byRiskLevel, hit => ({ level: hit.key[0] })),
		invoice: InvoiceV1,
		customer: CustomerV1,
	},
	query: ({ db }) => db.selectFrom("risk")
		.innerJoin("invoice", "invoice.$id", "risk.$id")
		.innerJoin("customer", "customer.$id", "invoice.customerId")
		.select(["customer.country", "risk.level"]),
	key: ["country", "level"],
})
```

Here `risk.$id` identifies the contributing invoice. Resolve the same document at one revision across both aliases. Both the selector's input obligations and the invoice's customer reference apply. A caller can query `eq: ["DE", "HIGHER"]`. A third risk symbol must fail unless the enum contract changes.

## Union and version coverage

The [v1 model](../../../test/versioned-documents/document-models/todo/v1/definition.ts) has item titles but no list title. To search item titles across versions, add the same `byCompletion` declaration to the [v1 version entry](../../../test/versioned-documents/document-models/todo/v1/index.ts). Then export this plan from `indexes/index.ts`.

```ts
import { defineIndex, from } from "document-model"
import { TodoV1, TodoV2 } from "../document-models/todo/index.js"

export const todosByItemTitle = defineIndex({
	name: "todosByItemTitle",
	sources: {
		v1: from(TodoV1.indexes.byCompletion, hit => ({ title: hit.key[1], completed: hit.key[0] })),
		v2: from(TodoV2.indexes.byCompletion, hit => ({ title: hit.key[1], completed: hit.key[0] })),
	},
	query: ({ db }) => db.selectFrom("v1").select(["v1.title", "v1.completed"])
		.unionAll(db.selectFrom("v2").select(["v2.title", "v2.completed"])),
	key: ["title", "completed"],
})
```

In a consumer, import the package collection as above.

```ts
const toShip = await client.read.queryIndex(indexes.todosByItemTitle, {
	eq: ["Ship", false],
	consistency: "complete",
	failOnProjectionError: true,
})
```

With the original `d1` fixture and a readable v1 document `d0` containing one open item `x` titled `Ship`, the v2 lookup `eq: [false, "Ship"]` finds `a` and `b`. The package query finds `x` on arm 0 followed by `a` and `b` on arm 1. Here the package puts title first so `prefix: ["Ship"]` can also find completed items. An upgrade of `d0` moves `x` to arm 1 exactly once.

Different models can share a result key too. In this example the order of the three arms is part of the public contract.

```ts
export const directory = defineIndex({
	name: "directory",
	sources: { invoice: InvoiceV1, customer: CustomerV1, supplier: SupplierV1 },
	query: ({ db }) => db.selectFrom("invoice")
		.select("invoice.customerName as name")
		.unionAll(db.selectFrom("customer").select("customer.name as name"))
		.unionAll(db.selectFrom("supplier").select("supplier.companyName as name")),
	key: ["name"],
})
```

```ts
const matches = await client.read.queryIndex(directory, { eq: ["Acme"] })
const customerIds: string[] = []
for (const hit of matches.results) {
	if (hit.arm === 1) customerIds.push(hit.documentId)
}
```

Require identical output names, order and compatible domains for all arms. Discriminate `unionAll` hits by arm. For document arms retain alias, type and exact version in the checked handle. Only the numeric `arm` travels on the hit. Keep private aliases out of remote schemas. Use separate aliases for two arms over one version. `union` and `distinct` collapse equal visible output tuples. Return a value hit keyed by the selected tuple with no arbitrary representative document. Require all selected columns in its key, using the declared null ordering. Retain every contributor internally so revoking one does not erase another.

A family lookup uses explicit version arms. A v1 arm can map a renamed field into a v2 result shape. Match the effective version exactly once per intended arm. Report covered versions in the handle. Adding a version never expands a pinned union. An unavailable required arm makes the plan unavailable.

A join can use `customer: from([CustomerV1, CustomerV2], ({ doc }) => ({ country: doc.state.global.country }))`. The callback sees fields compatible across the pinned versions. For renamed fields accept a version-keyed projection map in place of the callback, with exactly one mapping per version and one output signature. Require one family, distinct version numbers and the same canonical `$id`. Expand to a union of disjoint arms before matching. Capture transitions both into and out of covered versions and refresh reverse dependencies even if the lookup value stays equal.

A v1-only anti-join means “no visible v1 match.” After an upgrade to v2 the same PHID may match the two-version relation and miss the v1 relation. Report coverage in inspection and the result type. Never label a version-specific or permission-filtered miss as a dangling physical reference. Distinguish a verified out-of-domain version from an unknown version or missing required arm. The latter two cannot support a negative result.

## Grouping before or after a union

A `unionAll` **of groups** preserves each arm's results, including equal or empty keys. Give every output arm a zero-based integer `arm` in declaration order, fixed in the manifest. Flatten adjacent `unionAll` operations left to right. Do not flatten through a distinct, grouping or filtering boundary. Never renumber arms after filtering, authorization, partitioning or optimization. Use the pair of arm and arm-local identity to preserve duplicates. A subsequent `union` or `distinct` compares only the selected value tuple and removes the arm distinction at that boundary. Put **every** selected column in the final key, including measures. For example, group two queues by `label` and select a count as `n`. Use `key: ["label", "n"]` with `union`. Two groups of `["A", "1"]` produce one hit. `["A", "2"]` remains a separate hit. Filter counts after reducing the groups. The [set operation tests](../../../packages/document-model/test/definition/compiler/relations/sets.test.ts) also cover a `unionAll` nested inside a `union`.

If invoice and credit arms independently group USD amounts of 100 and 40, a one-row page returns `{ arm: 0, key: ["USD"], value: { total: "100" } }` followed by arm 1 with `"40"`. Reversing traversal reverses both pages. A caller seeing only credits still receives arm 1. Do not disclose contributor IDs on grouped arms. A combined report needs a different order of operations.

To **group contributions together**, allow a named `unionAll` of compatible row projections as the input of a grouped or ungrouped aggregate. The example measures gross activity, with both sources expressed as positive minor units. It returns one USD group totaling `"140"`.

```ts
export const activity = defineIndex({
	name: "activity",
	sources: { invoice: InvoiceV1, credit: CreditV1 },
	query: ({ db }) => db.selectFrom(
		db.selectFrom("invoice")
			.select(["invoice.currency", "invoice.totalMinor"])
			.unionAll(db.selectFrom("credit")
				.select(["credit.currency", "credit.totalMinor"]))
			.as("movement"),
	)
		.select("movement.currency")
		.select(eb => eb.fn.sum("movement.totalMinor").as("total"))
		.groupBy("movement.currency"),
	key: ["currency"],
	measures: { total: { unit: "currency" } },
})
```

Authorize and filter each arm independently. Require a common output signature and units. Preserve the arm and its full source identity internally through contribution deduplication, retractions, failures and distributed merging. Apply the outer predicates, grouping, measures and `having` once across the combined rows. The outer group drops the arm from its public identity. Do not add finalized averages or distinct counts from separate arms. This derived relation admits row-level arms only. Reject a grouped, ranked, paged or recursively derived arm in this position. An expanding join still needs an explicit [grain](#aggregates-and-facets) per affected arm.

## Joins

```ts
export const invoicesByCountry = defineIndex({
	name: "invoicesByCountry",
	sources: { invoice: InvoiceV1, customer: CustomerV1 },
	access: { scope: "drive", require: "read", traversal: "descendants" },
	query: ({ db }) => db.selectFrom("invoice")
		.innerJoin("customer", "customer.$id", "invoice.customerId")
		.select(["customer.country", "invoice.status"]),
	key: ["country", "status"],
})
```

The join compares the invoice's customer PHID to the canonical target document ID. Both aliases must belong to the requested drive. These reports include nested folders because they specify `traversal: "descendants"`. Omitting it selects direct children only, which means root-level entries when no folder is supplied. A direct call such as `client.read.queryIndex(invoicesByCountry, { driveId, eq: ["DE", "OPEN"] })` has the same membership requirements as the published query. A customer move can remove the pair even with no document edit. Check target type, version, branch, and store. A PHID on a workflow step can likewise refer to a [Connection](../../../packages/workflow/document-models/connection/v1/definition.ts). Indexing that PHID alone requires the step's scope. Adding the connection's status to the key requires both documents. Following a reference never grants access to its target.

| Binding | Contract |
| --- | --- |
| ID or alternate key | Bind an alternate key with `from(handle, …)` and join on its full compatible equality tuple. Resolve all permitted matches by default. Set `cardinality: { customer: "one" }` to allow at most one visible match per left row after `on`. Multiple matches fail the whole affected request with `INDEX_EVALUATION_FAILED` before pagination. Zero matches follow the join kind. An assertion never enforces uniqueness at write time. |
| Inner and many | Emit one row per authorized combination. Include each alias, document, and item identity in the stable row identity. A missing or denied match contributes nothing. |
| Left outer | Evaluate over the caller's visible inputs. A denied right side has the same result as a missing one. Return null for right-side payload fields, apply the declared null policy to keys, and never expose the reason. |
| Exists and anti-join | Decide existence after access checks, including any right-side filters. Prove absence over all relevant readable inputs at one cut. Unknown access or unaccounted readable work prevents proof. Denied work does not. |
| Chained and self joins | Resolve aliases in dependency order. Allow finite self joins with distinct aliases. Reject cyclic plan references. Recursive reachability uses a visited set, declared edge kinds, and a depth and work bound. |
| Scope | Default to the same store and branch. Require an explicit drive, cross-drive, or federated binding when crossing those boundaries. Check all participating containers. Never resolve a mutable slug as a permanent dependency. |

**Query execution** (`execution: "query"`) is the default. Materialize each source projection and its lookup keys. Resolve joins in batches with indexed probes against one consistent read view. The planner must provide a bounded execution strategy, including the sort when the final key spans sources. If it cannot, reject the plan with the missing access path. Avoid per-row client fetches.

**Materialized execution** (`execution: "materialized"`) is the other option. It stores positive candidate combinations and reverse dependencies. It saves repeated lookups at the cost of fan-out on writes. Both strategies must return identical authorized results at the same source frontier. Keep authorized absence, outer fallback rows, negative predicates, and visible cardinality checks at query time. Retain the independent left projection even when it has no matching right rows. A shared table of unmatched roots cannot answer a caller-specific outer join.

## Aggregates and facets

```ts
export const revenue = defineIndex({
	name: "revenue",
	sources: {
		invoice: InvoiceV1,
		customer: from(CustomerV1, ({ doc }) => ({
			displayName: doc.state.global.name,
		})),
	},
	access: { scope: "drive", require: "read", traversal: "descendants" },
	query: ({ db }) => db.selectFrom("invoice")
		.innerJoin("customer", "customer.$id", "invoice.customerId")
		.select([
			"invoice.customerId",
			"invoice.currency",
			"customer.displayName",
		])
		.select(eb => [
			eb.fn.sum("invoice.totalMinor").as("totalMinor"),
			eb.fn.countAll().as("invoices"),
			eb.fn.avg("invoice.totalMinor").as("averageMinor"),
		])
		.where("invoice.status", "=", "OPEN")
		.groupBy(["invoice.customerId", "invoice.currency", "customer.displayName"]),
	key: ["customerId", "currency", "displayName"],
	measures: {
		totalMinor: { unit: "currency" },
		averageMinor: { unit: "currency", scale: 2, rounding: "halfEven" },
	},
})

const totals = await client.read.queryIndex(revenue, {
	driveId,
	prefix: [customerId],
})
```

This report includes the entire authorized subtree and requires a visible customer in it. It groups open invoice amounts by customer, currency and current display name. A customer rename moves the group. To count invoices independently of customer visibility, omit the join and display name. Define `grain` as the ordered identity of one contribution **within each group**. Hidden internal identity columns can be used for grain without selecting them. When deduplicating visible combinations at that grain require all measure inputs to agree. For one contribution per joined combination include all expanding identities. Prove single-valued joins using canonical identity, never a domain-name convention.

The customer join targets `customer.$id` and cannot multiply invoices. For an expanding join, suppose `line` is an invoice-line document with `invoiceId`, `currency` and `amountMinor`. One invoice for 100 has two lines for 40 and 60. Group by currency after matching the invoice ID and currency.

Put `grain` and `execution` alongside `key` on `defineIndex`. For the first row below the options could be `{ grain: ["invoice.$id"], execution: "materialized" }`. All measures in one reduction share its grain. To count invoices and lines at different grains, use separate reductions. For a union with an expanding first arm use `grain: { arms: [["invoice.$id"], ["credit.$id"]] }` in declaration order. Require a tuple for each contributing arm, qualify aliases within that arm, and keep arm identity separate. For item contributions use `alias.$itemId` alongside `alias.$id`. Require a complete stable identity. The materialized option stores candidate combinations and still reduces authorized contributions at read time.

| Intended measure | Contribution identity | Sum |
| --- | --- | --- |
| `sum("invoice.totalMinor")` | `grain: ["invoice.$id"]` | 100 once, even when both lines match |
| `sum("line.amountMinor")` | `grain: ["invoice.$id", "line.$id"]` | 40 plus 60 |
| `sum("line.amountMinor")` at invoice grain | Conflicting values for one contribution | Return `INDEX_EVALUATION_FAILED` for the affected calculation. Never choose one line. |

Store one contribution per stable input row. Apply source authorization and drive membership before grouping, distinct, facets, thresholds, ordering, limits, or totals. A group hit contains `key`, typed `value` for any measures and, for a result-producing `unionAll`, `arm`. It has no synthetic document ID. A source ID used as a grouping key is a value visible in the authorized source. Resolving the customer's name adds a dependency.

- Missing and explicit null values share a null group. Group by `is_missing` itself to distinguish presence, or compute a Boolean presence column in `from` and group by it. Only grouping by the nullable value cannot justify testing individual contributors' presence in `select` or `having`. Checking `is_missing` in a predicate before grouping remains valid.
- Count rows by default. `count(field)` ignores nulls. `countDistinct` uses the full typed identity selected by the author. A join with three matching lines yields three combinations before the grain rule. Require an explicit grain for aggregates over expanding joins, such as one contribution per invoice or per line. Reject conflicting amounts for a deduplicated identity.
- Support sum, count, average, minimum, maximum, distinct counts, and faceted buckets. Null measures do not contribute to numeric operations. A null group key follows the declared skip or explicit null-bucket policy. An empty grouped query yields no groups. An ungrouped empty count is zero and other empty measures are null. Apply `having` to the result, including that empty-input aggregate. Combine averages using sum and non-null count. Recompute affected extrema or maintain value multiplicities on removal.
- Require a unit partition for money. The `unit` value names a selected, non-null group key alias. Here `unit: "currency"` refers to the output `currency` on each group. It is never a literal currency code. Check each measure's input against that partition. For a fixed unit, select the certified constant as a grouping column or require a codec that proves that single unit. Reject a free-text unit label, mixed units or a missing partition proof. Accumulate minor units or checked exact decimal values. Declare scale, rounding, and overflow behavior. Preserve integers beyond JSON's safe range as canonical decimal strings. The [Amount scalar](../../../packages/shared/scalars/declarations/amount.ts) stores a number and optional unit. A plan must declare its conversion and reject missing units or precision loss. Never silently sum unlike units.
- Keep contributions available to recompute after edits, retractions, and permission changes. A shared rollup is valid only with proof of identical visibility for every contribution under the current policy and membership versions. Otherwise reduce authorized contributions at read time. Dynamic conditions generally require this path. Always require settled coverage for aggregates. Explicit partial mode can omit known authorized failures and must mark every affected result page. Callers must not use partial results as proof of absence or as authoritative totals.

### Aggregate results and errors

Resolve every measure's codec and nullability in the manifest, including defaults. Use the same signatures for TypeScript, GraphQL and workflow results. Kysely's driver return type cannot select a public representation.

| Measure | Default contract |
| --- | --- |
| `countAll()`, `count(field)`, distinct counts and facet counts | Exact nonnegative `integerString`. TypeScript `string` and GraphQL `String!`, including `"0"`. A large group never changes the wire type. |
| `sum` | For integers use `integerString`. For exact decimals retain the input scale and encode a fixed-width fraction. For a floating-point sum round the exact accumulated result once to binary64, nearest with ties to even. |
| `avg` | Require explicit output scale and rounding for exact inputs. For floating-point input use the exact binary sum divided by count with one final binary64 rounding, or explicitly convert the inputs to exact measures. |
| `min` and `max` | Preserve the input value codec and its comparison order. Ignore nulls. |

For all non-count measures admit null if the group can have no non-null input, including ungrouped empty input. A nonempty group over a required value needs no null result. An `integerString` is ASCII base ten with an optional leading minus for signed measures. Zero is `"0"`. Reject extra leading zeros, negative zero, plus signs, fractions, exponents and whitespace. Use exact numeric comparisons, including for `having`, and accept an exactly representable integer literal in context. No implicit 32-bit or driver limit applies. To require a bounded numeric count or integer sum, specify `measures: { invoices: { encoding: "int32" } }`. This selects TypeScript `number` and GraphQL `Int!` for a count, with a signed 32-bit final range. A sum keeps its inferred nullability. Check any explicit measure override for compatibility at admission.

Accumulate integers and fixed decimals exactly on a common scale. For finite floating-point measures use exact binary accumulation followed by one specified rounding, or require an explicit conversion to an exact measure. Keep the numerator and count for averages. Merge and retract before rounding. Apply the output's overflow check once to the finalized group, then evaluate `having` against the same value the caller receives. Never saturate, truncate or reject an intermediate merely because the output codec is narrower. Bound accumulator storage from the input domain and row budget. If the strategy cannot do that, reject it before execution. For a declared maximum `M`, `[M, 1, -1]` and `[M, -1, 1]` must both return `M`. A final `M + 1` fails the whole affected query with `INDEX_OVERFLOW`.

If `having` repeats a selected aggregate, use the [same output encoding](../../../packages/document-model/test/definition/compiler/relations/reductions.test.ts) for every selection of that calculation. An average of 2 and 3 is `"2"` at scale 0 with half-even rounding and `"2.50"` at scale 2. Selecting both and asking `having` whether the average exceeds 2 is ambiguous. The compiler returns `PH-DM-INDEX-GRAIN` at `query.having` in either selection order. Select one precision for the report and format the display separately.

A deterministic evaluation error in a finalized measure, group expression or `having` fails the whole affected request, including with `failOnProjectionError: false`. Use `INDEX_OVERFLOW` for numeric overflow and `INDEX_EVALUATION_FAILED` for other errors such as division by zero. No partial page, cursor or shared failure receipt is valid. Check all relevant authorized groups within the requested key domain before pagination. Skip groups outside that domain only with proof of independence. Apply short-circuiting to each ordered predicate after combining all owners. A shard must never evaluate a caller's final threshold on its local subtotal.

For example, Alice sees a USD row with total 10 and null quantity. Bob also sees a row with total 20 and quantity 1. A threshold on `sum(total) / count(qty)` using `divide_decimal` fails for Alice and yields a ratio of 30 for Bob. A preceding `count(qty) > 0` guard safely excludes Alice's group. Neither caller's outcome changes the other's receipts.

If three invoices in one group have amounts 100, 200, and 700 and Alice can read the first two, the `revenue` hit carries `{ invoices: "2", totalMinor: "300", averageMinor: "150.00" }`. Revoking access to the second changes her next read to `{ invoices: "1", totalMinor: "100", averageMinor: "100.00" }` without a document edit. This assumes the customer is visible. Hiding that customer removes the entire group from this inner join and its country from the country report.

## Typed report parameters

A key range filters output groups. To vary which invoices contribute, bind typed values inside the package query. This supports request-time windows like those in the [analytics model](../../../packages/analytics-engine/graphql/src/AnalyticsModel.ts). Two customers with the same lifetime total can have different January totals.

```ts
export const dueByCurrency = defineIndex({
	name: "dueByCurrency",
	sources: { invoice: InvoiceV1 },
	parameters: {
		start: ph.Date({ required: true }),
		end: ph.Date({ required: true }),
	},
	query: ({ db, params }) => db.selectFrom("invoice")
		.where("invoice.dueDate", ">=", params.start)
		.where("invoice.dueDate", "<", params.end)
		.select("invoice.currency")
		.select(eb => eb.fn.sum("invoice.totalMinor").as("totalMinor"))
		.groupBy("invoice.currency"),
	key: ["currency"],
	measures: { totalMinor: { unit: "currency" } },
})

const january = await client.read.queryIndex(dueByCurrency, {
	params: { start: "2024-01-01T00:00:00Z", end: "2024-02-01T00:00:00Z" },
	eq: ["USD"],
})
```

- A `ph.enum` parameter identifies an enum and its symbols. Every comparison binds its order to the actual input column, including for list membership and `having` on an extremum. The same symbol can be compared against the original field and a custom-ordered key in one query. Source and property declaration order cannot choose that comparison order. A result descriptor checks the selected domain and preserves its input order. An ordered comparison between columns with different permutations still needs an explicit common order.
- Compile `params` as typed value placeholders. Accept scalar and enum descriptors and bounded homogeneous lists for membership. Reject undeclared or missing required values, invalid domains and excess elements. Bind optional omissions to declared defaults or typed null. For a bounded list, the descriptor defines nullability for the whole list and each element. A required descriptor accepts an empty list but rejects null lists and null elements. Optional lists can contain null. An omitted list and an explicitly empty list keep their distinct meanings. Reject undefined elements. Use ordinary predicate semantics, including an empty interval when `start >= end` in this example. Expose the same contract in TypeScript, inspection and GraphQL.
- Use parameters in the predicates of `on`, `where` and `having`. Using one in a projection, group key or aggregate input produces `PH-DM-INDEX-INPUT` at `parameters.<name>`. A bound value cannot name a field, operator, relation, grouping dimension, access policy or selector. Expose alternate groupings through separate checked plans. Materialize reusable parameter-independent inputs. Apply visibility before matching and reduction. Require bounded access paths for the supported parameter shapes. Never materialize an unbounded generation per request.
- Include parameter descriptors, defaults, limits, and binding positions in the plan digest. Bind normalized values to each request, cache, continuation and subscription. Reject changed arguments on continuation. Propagate bound values unchanged to every participant. Redact values in ordinary traces.
