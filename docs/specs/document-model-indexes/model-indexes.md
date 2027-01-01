# Model index declarations

[Document model indexes](../document-model-indexes.md) · [Todo example](../document-model-indexes.md#add-a-lookup-to-todo-v2) · [Computed enums](#custom-selectors-and-enum-keys) · [Multiple models](./package-indexes.md#package-indexes-across-models)

## Field and list indexes

### Choosing the lookup

The [Workflow model](../../../packages/workflow/document-models/workflow/v1/definition.ts) has a status, an optional trigger, and a list of steps. These proposed declarations go alongside its [existing modules](../../../packages/workflow/document-models/workflow/v1/index.ts).

```ts
indexes: ({ doc, index }) => {
	const { global } = doc.state
	return {
		byStatus: index(global.status),
		byStatusAndName: index([global.status, global.name]),
		byTriggerConnection: index(global.trigger.connectionId),
		byPiece: index.each(global.steps, step => ({
			key: [step.pieceName],
		})),
		byPieceAction: index.each(global.steps, step => ({
			id: step.id,
			key: [step.pieceName, step.actionName],
			include: { name: step.name },
		})),
	}
}
```

`byStatusAndName` supports a status prefix. Here `name` is required, and the longer key orders matches by name before document ID. The shorter key orders matches by ID. Use one plan only if its rows, disclosure and order suit both callers.

**A shared prefix alone does not imply equivalent results.** Given `index([global.status, global.assignee])` with an optional assignee, an enabled, unassigned record has no entry by default. A complete, strict prefix lookup still misses it. Retaining nulls fixes that omission. Reading `assignee` can still require additional permissions or introduce a projection failure.

Report `PH-DM-INDEX-OVERLAP` only when the compiler proves equal source and version coverage, predicates, entry identity, multiplicity, access obligations, payload needs and failure behavior after projecting the longer key to the shorter one. Every extra component must be total or retain nulls. In set mode two suffixes can produce two hits for one prefix. Without proof, suppress the suggestion. Identify differences in key shape, order and pagination. Never rewrite callers or delete a published handle automatically.

`byPiece` answers "Which workflows use this piece?" once per workflow for a given piece. `byPieceAction` answers "Which steps use this action?" and can return several steps per workflow. Both key components must come from the same step. A workflow with steps `(mail, send)` and `(chat, read)` must never match `(mail, read)`.

The [workflow service](../../../packages/reactor-workflow/src/reactor/service.ts) already lists workflows by type and checks status during startup. A status query could select candidates for its enabled-only work. Startup also calls `updateRegistration` for other statuses. Replacing the entire listing with an enabled-only query would change behavior.

### What the callback receives

`doc` follows the [model state](../../../packages/shared/definition/model/types.ts) and [document header](../../../packages/shared/document-model/documents.ts). During declaration it is a tree of typed references. During `index.compute({ reads, select })` the selector receives actual, deeply readonly values from one consistent snapshot. The same path names work in both contexts. There is no injected `global` or custom `fn`.

| Reference | Data and effect |
| --- | --- |
| `doc.state.global` | This version's global descriptor. A field reference adds the source scope and path. |
| `doc.state.local` | Only present with a local descriptor. Any dependency makes the complete plan device- and user-local, including through a package query. |
| `doc.header` | Approved `id`, `documentType`, `branch`, `createdAtUtcIso`, `slug` and `name`. Require document visibility and the host's metadata policy. |
| `doc.state.document.version` | Normalized effective schema version. Deletion, purge and producer versions remain mandatory lifecycle checks for every source. |
| Other fields | Exclude `state.auth`, secrets, signatures, hash settings, deletion details, cross-scope revision maps and last-modified timestamps. Exclude operations, clipboard and initial state. Use an explicit history source for past events. |

For example, `index([doc.state.global.status, doc.header.name])` observes renames even when status stays constant. `index([doc.state.local.favorite, doc.state.global.status])` requires both scopes. Derive scope requirements independently for each named index. Reusing the same callback never makes sibling indexes local.

Assemble the snapshot from [accepted scope rows](../../../packages/reactor/src/read-models/document-view.ts) for one document, branch and effective version. [Processor deliveries](../../../packages/shared/processors/types.ts) depend on replay mode and can contain newer or missing state. They cannot serve as the snapshot contract. A proven [unseeded source](./maintenance.md#source-eligibility) has no domain contribution. Missing required scope data without that proof means incomplete coverage. An optional field missing from a verified scope follows the field's null policy. A host unable to authorize a declared field refuses that capability. It cannot silently substitute a redacted document.

### Declaration rules

Use the `.version()` boundary because it has the state descriptors, the module list, and a single compilation step. `index` declares an ordered key. `eb` supplies Kysely expressions. Direct fields infer their schema and need neither a type annotation nor a query builder.

| Form | Entry identity within a document | Result |
| --- | --- | --- |
| `index(ref)` or `index([ref, ...])` | Document | Zero or one key tuple |
| `index.each(list)` for a list of scalars | Distinct scalar | One single-component tuple per distinct non-null value |
| `index.each(list, item => ({ key }))` | Distinct key tuple | One entry per distinct tuple in this document |
| `index.each(list, item => ({ id, key, include? }))` | Required stable item ID | One entry per matching item, even with equal keys |

| Declaration | What specifies the key | Filter and payload | Order |
| --- | --- | --- | --- |
| `index(…)` | A scalar reference, expression or tuple. Use `{ key, expression }` to declare output descriptors. | Chain `.where(predicate)` and `.include({ alias: ref })`. | Chain `.order(…)`. |
| `index.each(…)` | Return a tuple of references or expressions as `key`. | Return `where` and, with `id`, `include` in the same item binding. | Chain `.order(…)` on the result. |
| `index.compute(…)` or `index.computeMany(…)` | Declare a tuple of descriptors as `key`. | Skip in `select`. Declare `include` descriptors for a payload. | Chain `.order(…)` on the result. |
| `defineIndex(…)` for ordered rows | List selected aliases as `key`. | Use the builder's `where`. Other selections form the payload. | Set `order` on the plan. |

For example, write `index(doc.header.name)` for a single name. In `index({ key: [ph.String()], expression: doc.header.name })`, `key` declares the output type and `expression` supplies its value. If you copy the item form `index({ key: [doc.header.name] })` here, [the diagnostic](../../../packages/document-model/test/definition/model/model-indexes.test.ts) points to the missing `expression` and suggests both forms.

For an open-only view, bind the predicate to the same todo as its title. This lookup cannot answer a request for completed items.

```ts
indexes: ({ doc, index, eb }) => ({
	openByTitle: index.each(doc.state.global.todos, todo => ({
		id: todo.id,
		key: [todo.title],
		where: eb(todo.completed, "=", false),
	})),
})
```

- Run the synchronous callback once per compilation. Accept a plain record of named context-bound tokens. Reject foreign tokens, accessors, unknown options, empty keys, and unsafe or reserved names. Use the existing name and normalization checks. Report duplicate literal names before JavaScript overwrites them.
- Use schema field names. A nullable intermediate object remains traversable as a reference and propagates nullability to its leaves. Resolve each list through an explicit `each` binding. Reject implicit expansion, indexes into arrays, unbounded recursive traversal, and traversal through opaque JSON. Keep object and list references distinct from scalar expressions.
- Keep reference metadata out of the schema property namespace. A field called `then`, `as` or `toOperationNode` must resolve as data. Only scalar leaves implement Kysely's expression protocol. Do not await, spread or implicitly coerce references. JavaScript cannot intercept truthiness, equality or every conditional. Require source checks for reference use in JS branches, interpolation, operators or value methods during declaration, including through aliases. Reject unanalyzable dynamic declaration helpers in the checked build. Use `eb.case()` or a selector for data-dependent branches. For example, a helper that receives an optional reference cannot test `extra === undefined` in JavaScript when a caller passes `doc.header.name`. Pass a fixed tuple of keys at each call site instead.
- Accept helpers whose bodies the source checker can resolve to a finite set of supported bindings. For example, `const by = (field: typeof global.status) => index(field)` followed by `by(global.status)` preserves the reference. Follow immutable aliases, destructuring and statically resolved imports. A loop over a fixed tuple may expand to unique literal names. Reject `builders[process.env.MODE](global.status)` and computed spreads whose keys or dependencies cannot be established. Point to the unresolved edge and its call site. A successful sample execution cannot justify a dynamic choice.
- Infer completion and types from the descriptor graph. Keep literal tuple order. Resolve the list path before offering item fields. Bound type expansion for recursive descriptors and validate all inputs at runtime, including JavaScript and loaded manifests. Use the typed segment builder for a path beyond automatic inference.
- By default skip an entry if a nullable key segment is absent or null. A missing optional list or null list element contributes nothing. Preserve `false`, zero, and the empty string. A missing required field or a value of the wrong type is a projection error. Validate the fields the plan reads.
- In item mode require a non-null string-like ID for a single list, or a tuple of such IDs for nested items. Detect duplicate IDs across the list before emitting rows. The [Todo reducer](../../../test/versioned-documents/document-models/todo/v2/modules/todo-operations.ts) permits them. Withhold that document's contribution to that plan, record a diagnostic, and retry on correction. Never substitute an array position or silently keep one item.
- `.include({ alias: ref })` on a document index and `include` on an identified item accept named scalar references and expressions. Return a typed `value` object with those names, normalizing absent optional values to null. Omit `value` without `include`. Reject the ID as a redundant include. Set mode has no way to choose between two payloads for the same key.
- Support String, ID, OID, PHID, enums, Boolean, Int, finite Float, Date, and DateTime. Compare text by UTF-8 bytes, case sensitive, with no locale folding. Order false before true and numbers numerically, treating negative zero as zero. Reject non-finite values. Compare both temporal scalars by instant using the [temporal codec](#temporal-keys). Other scalars need an explicit versioned codec and ordering tests.

A helper can accept `ModelIndexContextOf<typeof invoiceModel>` from `document-model`. Use the builder returned by `defineDocumentModel`. The type preserves its literal version and the absence of a local scope. Exported helpers must produce portable TypeScript declarations for a [standalone package](../../../packages/document-model/test/packaging/packed-consumer.test.ts). The [helper example](../../../apps/academy/docs-next/02-document-models/10-add-an-index.md#move-an-index-to-a-helper) keeps the public index name in the version entry.

### Ordering components

Use one option per key component. On any model index use `.order([...])`. On `defineIndex` use the same tuple in `order`. Omit the whole tuple for defaults. A string such as `"desc"` sets only `direction`. An object supports `direction`, `nulls` and, for an enum, `enumOrder`. Reject conflicting declarations, unknown options and mismatched lengths. Normalize defaults into each component before digesting.

For a task with optional assignee and due date, `index([global.assignee, global.dueDate]).order([{ nulls: "first" }, "desc"])` emits an unassigned task with a due date and skips an assigned task with no due date. The resulting key is `readonly [string | null, string]`. A nullable path propagates through this check.

| Component option | Default and effect |
| --- | --- |
| `direction` | `"asc"`. Use `"desc"` to reverse only the non-null values in that position. |
| `nulls` | `"skip"` omits the entire entry if this position is null. For a nullable component `"first"` or `"last"` retains it as a distinct value, normalizing an absent optional path to null. Only those positions accept explicit null in equality, prefix and bounds. |
| `enumOrder` | Use the input's [enum order](#custom-selectors-and-enum-keys) unless an exhaustive permutation overrides it. The permutation defines ascending values before applying direction. |

Sort lexicographically. For `.order(["desc", "asc"])` the sequence `(2,A), (2,B), (1,A)` is forward. Place nulls independently of direction and use ascending identity ties in forward traversal. Reverse traversal reverses the whole sequence, including nulls and ties. Bind the comparator to the plan digest, storage codec and cursor.

Apply `gt`, `gte`, `lt` and `lte` in ascending value order with the declared null placement, independent of sort and traversal direction. Within the equal prefix, test the null bucket separately from the non-null interval. Emit the matching segments in traversal order. Seek strictly beyond the last visible tuple and identity across **all** remaining segments. Look ahead across a segment boundary before deciding there is no next page. For descending numbers with nulls first, `lt: 2` on `[null, 3, 2, 1]` returns `[null, 1]`. A single contiguous scan between those hits would also visit 3 and 2, which must stay excluded.

## Computed and partial indexes

Use Kysely's [expression builder](https://kysely.dev/docs/recipes/expressions) with typed document references. The remaining billing examples use these illustrative materialized versions. The fields below are required. Text fields are strings unless a different type is shown.

| Module | Global fields used in the examples |
| --- | --- |
| `CustomerV1` | `name`, `firstName`, `lastName`, `email`, `country`, `status` including `ACTIVE` |
| `InvoiceV1` | `customerId` (PHID), `customerName`, `status` including `OPEN`, `dueDate` (`ph.Date`), `currency`, `totalMinor`, `paidMinor` and `riskScore` (the last three are integers) |
| `CreditV1` and `SupplierV1` | A credit has `currency` and integer `totalMinor`. A supplier has `companyName`. |

Each `indexes:` fragment belongs inside the owning version's `.version({ modules, indexes })`. Combine named entries in one callback. The first fragment belongs to `CustomerV1` and the second to `InvoiceV1`.

```ts
indexes: ({ doc, index, eb }) => {
	const { global } = doc.state
	return {
		byEmail: index(eb.fn<string>("lower", [
			eb.fn<string>("trim", [global.email]),
		])),
		byFullName: index(eb.fn<string>("concat", [
			global.firstName, eb.val(" "), global.lastName,
		])),
		activeByCountry: index(global.country)
			.where(eb(global.status, "=", "ACTIVE")),
	}
}
```

```ts
indexes: ({ doc, index, eb }) => {
	const { global } = doc.state
	return {
		byDueYear: index(eb.fn<number>("year", [global.dueDate])),
		byBalance: index([
			global.currency,
			eb(global.totalMinor, "-", global.paidMinor),
		]),
		openByDueDate: index(global.dueDate)
			.where(eb(global.status, "=", "OPEN")),
		byCustomer: index(global.customerId).include({
			name: doc.header.name,
			amount: global.totalMinor,
			currency: global.currency,
		}),
	}
}
```

Use `eb.val` for a literal in a reference position. The right side of a comparison accepts a value or another expression. Repeated `.where` calls form a conjunction. Bind item predicates inside the item callback as `where`. Filter before evaluating the output. Collect dependencies from all clauses, including conditions, unselected branches, rejected rows and includes.

### Kysely boundary

[Relational processors](../../../packages/shared/processors/relational/types.ts) use Kysely, and [Workflow](../../../packages/reactor-workflow/src/reactor/store.ts) already composes expressions. Use the [workspace version](../../../pnpm-workspace.yaml) and [separate construction from execution](https://kysely.dev/docs/recipes/splitting-query-building-and-execution). The shared definition compiler owns the adapter. Reactor consumes only the portable plan. Keep Kysely out of exported handle types, wire data and plan digests.

1. Supply a narrowed `ExpressionBuilder` over no physical tables for model declarations. Give scalar references the Kysely `Expression<T>` protocol with an opaque column binding registered for this compilation and lexical item. Resolve the binding back to a descriptor path. A string such as `"doc.state.global.status"` is invalid as a native column. Never treat JSON text extraction as a lossless scalar conversion.
2. For package queries supply only the declared virtual relations. Capture the returned builder's operation tree synchronously before any execution. Use a driverless construction context with execution disabled. Never attach a connection, tenant schema, plugin, or request context. Authoring runs as trusted package code. A restricted builder alone cannot sandbox a package.
3. Walk every node and property with size, depth and cycle guards. Resolve every alias, reference, literal, operand and binding against the active context. Reject unknown nodes or attributes, raw SQL anywhere, undeclared relations, dynamic identifiers, plugins, functions outside the registry, unsafe casts and volatile operations. Never execute the submitted tree or splice generated SQL into a query. Report the first unsupported node, source span and a supported rewrite.
4. Lower to versioned fields, literals, operations and relational steps. Recompute types, nullability, scope, locality, identity and provenance from the canonical tree on import. Reject disagreement with the manifest. A Kysely type parameter, `$castTo` or `$notNull` can disappear at runtime. Ban those assertion methods in checked declarations. Check explicit generics against registered signatures during source checking. Runtime validation relies exclusively on recovered types and declared result descriptors.
5. Execute through the common evaluator. A storage adapter may generate fresh parameterized SQL from validated nodes only after proving equivalent codecs, authorization placement and operator semantics. Otherwise use the bounded reference strategy or refuse admission. Never hash generated aliases, compiler object identity, dialect SQL or Kysely nodes. Gate Kysely upgrades with captured-tree fixtures and differential tests across supported versions. Equivalent plans retain their digest.

### Expression semantics

| Accepted form | Portable contract |
| --- | --- |
| References, `eb.val`, comparisons, `in`, `is null`, `and`, `or`, `not` | Compare compatible codecs. An empty set has no matches. Use three-valued logic. Only true passes a filter. Normalize optional absence to null for ordinary expressions. A registered `is_missing` on a direct path tests presence before normalization. |
| `+`, `-`, `*`, `/` | Use the [numeric rules](#arithmetic-and-predicate-evaluation) below. Reject ambiguous domains at compilation. Evaluated overflow, invalid input and division by zero fail the row contribution or the [group calculation](./package-indexes.md#aggregate-results-and-errors) at their logical stage. |
| `eb.fn` with `trim`, `lower`, `upper`, `concat`, `year`, `calendar_day` | Pin whitespace, Unicode tables and normalization, byte order and calendar versions. Use UTC for instants and calendar components for dates. These functions and arithmetic propagate null. Native SQL defaults can differ. |
| `eb.case()` and `eb.fn.coalesce` | Validate every branch against a common domain. Evaluate only the selected result or first non-null value. An omitted else yields null. A skipped branch still counts for access and invalidation. |

Each registered operation declares version, argument and result domains, null behavior, evaluation order, cost and reference vectors. For ambiguous or domain-specific results use `index({ key: [descriptor], expression })`. For several components pass parallel tuples, for example `index({ key: [A, B], expression: [exprA, exprB] })`. A scalar expression is shorthand for one component. Reject arity mismatches. Unknown function result types require a verified signature. Custom business logic uses `index.compute`.

### Arithmetic and predicate evaluation

Use these rules for model expressions, package clauses, parameters and preview. Record the resolved operand and result codecs at each node. The [scalar factory](../../../packages/shared/definition/dsl/scalar-fields.ts) uses `z.number()` for both `Int` and `Float`. The index codec must also enforce the [signed 32-bit contract](../../../packages/shared/definition/compiler/input-default.ts) for `Int`. Reject an invalid literal at compilation, a bad bound with `INDEX_INVALID_QUERY` and a bad stored value as a failed contribution. Index validation never changes an accepted write.

| Operands | Result of one expression node |
| --- | --- |
| `Int` with `Int` | For `+`, `-` and `*` compute exactly, then check the signed 32-bit result at this node. In `byBalance`, `2147483647 - (-1)` fails. A bound of `2147483648` is invalid even on an empty index. For division choose a domain explicitly. |
| `Float` with `Float` | For `+`, `-`, `*` and `/` round once per node to binary64, nearest with ties to even. Normalize negative zero. Reject a zero divisor or non-finite result. Preserve parentheses and prohibit reassociation or fused operations that change the result. `0.1 + 0.2` does not match `eq: [0.3]`. |
| Mixed or wider domains | Bind an untyped numeric literal to the counterpart's domain when valid. Reject implicit conversions between typed operands. Use `eb.fn<number>("to_float", [qty])` for an explicit `Int` to `Float` conversion. Use a checked exact codec for wider amounts. |

For exact decimal arithmetic the registered Kysely functions `to_decimal(value, precision, scale)` and `divide_decimal(left, right, precision, scale, rounding)` accept integer or exact decimal values. Pass constants with `eb.val`. Require a positive supported precision, scale from zero through precision, and a supported rounding mode. Require `halfEven` on every host supporting decimals. Conversion must be lossless. For `+`, `-` and `*` over equal decimal codecs keep the same precision and scale and reject loss. Divide exactly and round once to the declared scale before checking the final digit bound. Encode as a base-ten string with fixed fractional width, no exponent, no plus sign, no redundant leading zeros or negative zero. Compare numerically. Reject unsupported precision or scale at admission. The [wider accumulators](./package-indexes.md#aggregates-and-facets) used by aggregates apply only after row evaluation.

**Predicates run in declaration order.** Evaluate `and` and repeated `where`, `on` or `having` clauses left to right. Stop on false for `and` and true for `or`. An unknown Boolean alone cannot decide either. Apply the three-valued truth table to the evaluated operands. Propagate the first evaluated error. Ordinary strict arithmetic and functions evaluate arguments in order, propagate null before applying the operation, and never mask an argument evaluation error. Preserve operand order in the digest. Push down or reorder only with proof of identical values and failure behavior.

For nullable floating-point `qty` and floating-point `total`, `qty != 0 AND total / qty > 5` filters zero safely. Reversing the clauses evaluates division first and fails for zero. With `qty = null` both orders filter the row without failure. Schema validation of declared inputs, authorization, dependencies, identity checks and admission limits apply independently of runtime short-circuiting. A skipped expression cannot hide a forbidden dependency.

### Temporal keys

[`ph.Date`](../../../packages/shared/scalars/declarations/date.ts) and [`ph.DateTime`](../../../packages/shared/scalars/declarations/date-time.ts) both validate with `z.iso.datetime()`. Apply the scalar validator on writes, fixtures and bounds. Reject day-only `"2024-06-01"` for both. Normalize equivalent UTC representations, including trailing fractional zeros. Compare whole seconds then the exact fractional part, right-padding with zeros. Never round through JavaScript milliseconds or a database timestamp. If the declared codec precision or key limit cannot preserve a value exactly, reject it. Use the same ordering for equality, ranges, sorting, grouping and cursors.

For a day key use `eb.fn<string>("calendar_day", [global.dueDate, eb.val("Europe/Berlin")])`. Require a constant zone and pinned time-zone rules. Return a validated calendar-day string `YYYY-MM-DD` ordered by calendar components. Convert the instant into that zone before extracting the day. A local day spans consecutive local midnights and can differ from 24 hours. Reject unsupported zone data. `year` on an instant uses UTC. Never infer a host zone.

Index a due instant and pass the cutoff in the query. A due time of `2024-06-01T09:00:00Z` is before `2024-06-01T18:00:00Z` even though both share a UTC day. A stored `isOverdue` computed from the current clock would change without a write. Pin a relative cutoff to an explicit instant on the first page and carry the same instant in the cursor. Live time windows schedule query refresh at the next boundary.

### Custom selectors and enum keys

Use `ph.enum` for a finite key. For a fixed threshold, start with a Kysely expression. It works on hosts without a selector executor. In the illustrated invoice version entry, add the following declaration to the existing version.

```ts
import { ph } from "document-model"
import { invoiceModel } from "./definition.js"
import { invoiceOperations } from "./modules/invoice-operations.js"

const RiskLevel = ph.enum("RiskLevel", {
	values: ["HIGHER", "LOW"],
})

export const invoiceV1 = invoiceModel.version({
	modules: [invoiceOperations],
	indexes: ({ doc, index, eb }) => ({
		byRiskLevel: index({
			key: [RiskLevel],
			expression: eb.case()
				.when(doc.state.global.riskScore, ">", 80)
				.then("HIGHER" as const)
				.else("LOW" as const)
				.end(),
		}),
	}),
})
```

The family exports `InvoiceV1`. Scores 80 and 81 produce `["LOW"]` and `["HIGHER"]` respectively. The key is `readonly ["HIGHER" | "LOW"]`. Type-check selector returns, equality, prefix, bounds, and group keys against that tuple. Reject `["HIGH"]` at compile time and on untyped input. The [enum builder](../../../packages/shared/definition/dsl/field.ts) and [descriptor types](../../../packages/shared/definition/dsl/types.ts) already preserve names, including the object form of a value.

```ts
const risky = await client.read.queryIndex(InvoiceV1.indexes.byRiskLevel, {
	eq: ["HIGHER"],
})
```

When the calculation needs TypeScript, replace just the `indexes` property with **one** of these alternatives. Prefer `inputs` when only a few fields are needed. Use `reads` when the calculation needs approved document roots. This second rule also flags invoices whose header name starts with `"Review "`. A header rename can change its key. Both require [isolated execution](./tooling.md#offline-preview-and-explanation).

```ts
indexes: ({ doc, index }) => ({
	byRiskLevel: index.compute({
		key: [RiskLevel],
		inputs: { score: doc.state.global.riskScore },
		revision: 1,
		select: ({ score }) => [score > 80 ? "HIGHER" : "LOW"],
	}),
})
```

```ts
indexes: ({ index }) => ({
	byRiskLevel: index.compute({
		key: [RiskLevel],
		reads: ["header", "state.global"],
		revision: 1,
		select: doc => {
			const flagged = doc.header.name.startsWith("Review ")
			return [flagged || doc.state.global.riskScore > 80 ? "HIGHER" : "LOW"]
		},
	}),
})
```

Preserve case literals with `as const`. Require the explicit enum signature for computed enums. Check all literals, including unreachable branches, against the domain. A generic such as `eb.fn<"HIGHER" | "LOW">("lower", ...)` cannot turn arbitrary text into an enum. Require a finite-domain proof for declarative enum outputs and validate selector results at runtime.

Accept a scalar descriptor, enum descriptor or enum reference at each `key` position. For every emitted key validate the tuple before applying the component's null policy. A permitted `[null]` can produce a hit. Returning `null` from a single selector always skips the document.

| Selector | Return without `include` | Return with `include` |
| --- | --- | --- |
| `index.compute` | A key tuple or `null` | `{ key, value }` or `null` |
| `index.computeMany` | An array of `{ id, key }` | An array of `{ id, key, value }` |

Declare `include` as a named descriptor map. For `computeMany` declare an `id` descriptor or tuple of descriptors following the item identity rules. An empty array emits nothing. Validate all rows before publishing any. Reject duplicate identities, wrong arity, coercions, invalid enums, promises, generators and undeclared output fields.

- Normalize `[RiskLevel]` and `[ph.ref(RiskLevel, { required: true })]` to the same signature. A field path to a stored enum infers its domain. Index-only enums live in the plan and never change the model's state schema. Carry the qualified enum identity and allowed symbols through inspection, generated GraphQL types, and client transport. Reject conflicting definitions sharing an identity.
- Store and compare exact symbols. The default ascending order is bytewise by symbol, independent of declaration order. A key override such as `.order([{ enumOrder: ["LOW", "HIGHER"] }])` must list every symbol once. Deprecation keeps a symbol valid. Removing it requires an explicit mapping or produces a failed contribution on old data.
- Carry the qualified domain and its ascending permutation in the output codec, including through aliases and `from(handle, ...)`. Comparisons, extrema and new key components use their input codec. Direction and null placement belong only to traversal. A new output override changes the emitted key and downstream ordering, never an earlier predicate on its source. Equality compares symbols in the same domain. For ordered operands, case results or union arms with conflicting orders, require an explicit common order before combining them. Reject an ambiguous merge. Domain and order changes affect the digest.
- For a three-value risk index ordered `LOW, MEDIUM, HIGHER` and exposed as `risk.level`, `where("risk.level", ">=", "MEDIUM")` includes `MEDIUM` and `HIGHER`. Its maximum is `HIGHER` even if the source scan is descending. A predicate on the original model field uses byte order. To compare by risk rank, bind the explicitly ordered key via `from(handle, ...)`.
- Require exactly one nonempty input form. `inputs` maps names to typed references and supplies only that frozen record. `reads` selects whole approved roots from `header`, `state.document`, `state.global` and `state.local`. Infer the exact deeply readonly document subset. Unselected properties are absent from the type and runtime object. Use the same metadata projection for both forms. Normalize optional values consistently across preview and execution.
- Every declared input contributes to authorization, locality and invalidation on every invocation. Never infer reads by tracing a sample execution. Resolve a versioned field policy recursively, including nested objects, lists and union arms. Reject a whole-domain read containing forbidden descendants, even through a selector, alias or opaque payload. Suggest narrower inputs. For example, a [Connection](../../../packages/workflow/document-models/connection/v1/definition.ts) selector cannot turn a restricted secret reference into a public boolean. Invalidate affected plans and cached decisions when the policy changes.
- Derive the selector ID from the owning logical plan ID and its `select` slot. File moves and local variable names cannot change the ID. Require a positive integer `revision`. Include the input and output signatures, decoder and executor semantics and a portable digest of the selector's closed module graph in the plan. Resolve statically imported helpers and constants transitively. Reject dynamic captures with a diagnostic naming the captured value. [Compare revisions](./tooling.md#compare-a-release) before publishing or installing.
- Bind executable artifacts only from a trusted installed package. Verify the separate artifact digest for each target. Never reconstruct functions from source strings or accept executable query input. Inspection reads the plan without executing the selector.
- Run custom code with explicit CPU, memory, output, and cancellation limits in an isolated executor that can terminate a stuck computation. Deny ambient I/O, dynamic imports, secrets, randomness, clock access, and mutable shared state. A worker thread by itself cannot enforce those restrictions. Require a host-approved isolated runtime or decline the capability. Compare repeated runs on frozen fixtures and replay under different schedules. These tests cannot prove arbitrary JavaScript deterministic. A data-dependent exception, limit breach or divergent output fails that source revision atomically, including withdrawal of any previous result. Quarantine its input until repair. Stop serving an executor or plan across callers only for independent evidence such as a failed public conformance fixture, invalid bundle or broken isolation. A hidden document alone cannot switch a plan off for others.

Browser hosts that advertise selectors must supply a constrained execution engine, for example a bounded interpreter in a worker with an isolated heap, instruction budget, no host imports and explicit value transfer. The worker supplies cancellation. The engine enforces available APIs and memory. Verify the same bundle semantics on every supported host. Refuse unsupported selectors before activation. Never move a local computation to a server to compensate.

### Canonical selector inputs

Apply one versioned decoder before any selector runs in preview, backfill, live projection or recovery. [Snapshot content](../../../packages/reactor/src/storage/migrations/006_create_document_snapshot_table.ts) uses JSONB. Reading the Todo fixture back from PGlite can change the second property of a todo from `completed` to `title` without changing a value. Freezing each original object preserves the discrepancy.

1. Validate the declared projection and its field policy. Preserve presence separately through reference evaluation so `is_missing` works. For selector inputs omit missing optional object members, preserve explicit null and reject missing required members. Mark possibly absent members optional in the selector type. The [ordinary state type](../../../packages/shared/definition/dsl/types.ts) alone describes nullable values, not missing properties. For an explicitly bound alias whose optional path is absent, supply null and reflect that in its type. Keep these cases distinct in dependency comparisons.
2. Reconstruct plain, null-prototype records recursively from own data properties. Reject accessors, symbols, sparse arrays, cycles, undefined values and keys that collide after decoding. Enumerate array-index property names in ascending numeric order and remaining names by UTF-8 bytes. Retain array order, multiplicity and explicit nulls. Make fresh copies so reference identity cannot reveal input sharing. Normalize scalars with their codecs, including negative zero, instants and [well-formed strings](../../../packages/reactor/src/read-models/document-view.ts).
3. Deep-freeze the reconstructed input inside the isolated runtime. Disallow ambient locale, time zone and implementation-dependent text transformations unless the executor pins their semantics. Revalidate outputs through the result codecs. Include decoder and runtime semantics versions in the digest. Compare the exact key, payload and failure code across targets. A source-dependent output from two equivalent fixtures fails conformance.

### Collections and schema variants

Bind nested collections lexically. For example, `index.each(global.orders, order => index.each(order.lines, line => ({ id: [order.id, line.id], key: [global.currency, line.sku] })))` keeps currency on the root and correlates each line with its own order. Reject an item reference that escapes its binding. Use a non-null identity tuple unique within the root. Validate each parent identity before expansion. An unbound array in a scalar expression is an error. Require explicit bounded pair expansion for independent lists, with both item identities in the row key. Apply limits to visited items and intermediate products as well as output.

For unions and interfaces, allow common fields or an exhaustive `match` on the schema discriminator. Every variant returns a compatible tuple or declares a skip. A new variant requires revalidation. Recursive paths are finite sequences of typed segments. A typed `path` builder consumes one segment at a time when recursive autocomplete reaches its bound. Open JSON requires a declared decoding schema or an isolated selector.
