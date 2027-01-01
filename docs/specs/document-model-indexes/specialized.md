# Specialized queries and data sources

[Document model indexes](../document-model-indexes.md) · [Query options](./queries.md#query-contract) · [Provider approval](#provider-approval-and-withdrawal) · [History](#history-changes-and-external-facts)

For specialized plans, the kind-specific field mapping replaces the ordered `key` when ranking defines the result order. All kinds use the same plan identity, authorization, source receipts, limits, and erasure rules. A backend must declare supported operations, ordering, exactness, consistency, deletion guarantees, and resource budgets. A host rejects unsupported semantics with `INDEX_CAPABILITY_MISSING` and names the requirement. A successful query never silently changes its meaning.

## Full-text, spatial, vector, and hybrid search

Use the [package index setup](./package-indexes.md#virtual-relations) to declare `searchNotes`. Here `NoteV1` has required string fields `title` and `body`. Run the query with a [caller-bound client](../document-model-indexes.md#read-the-open-items) admitted for this plan.

```ts
export const searchNotes = defineIndex({
	name: "searchNotes",
	kind: "text",
	sources: { note: NoteV1 },
	query: ({ db }) => db.selectFrom("note").select(["note.title", "note.body"]),
	fields: ["title", "body"],
	analyzer: "english-v1",
})

const hits = await client.read.queryIndex(searchNotes, {
	search: { text: "release notes", mode: "phrase" },
	limit: 20,
})
```

| Kind | Plan and request | Required semantics |
| --- | --- | --- |
| Text | Pin field weights, analyzer, language, Unicode rules, tokenization, stemming, stop words, and ranking version. Accept typed terms, phrase, or text prefix. | Empty analyzed input returns no hits. Escape query syntax and highlights. Score on visible statistics or fixed public weights. Hidden documents cannot affect suggestions, snippets, ranking, or facets. |
| Spatial | Declare coordinate system, axis order, units, valid geometry types, and distance algorithm. Accept a box, radius, intersection, or nearest query. | Reject invalid coordinates, non-finite radii, and incompatible systems. Specify inclusive boundaries, longitude wrapping across the antimeridian, polar behavior, and exact geometry checks after candidate filtering. Order nearest by distance then identity. |
| Vector | Pin model artifact and revision, preprocessing, dimensions, normalization, metric, precision, and zero-vector policy. Accept an embedding of that signature or text for the same approved provider. | Reject dimension, model, or metric mismatch and non-finite values. Default to exact authorized nearest neighbors. Approximation requires explicit consent, reported semantics, and an isolated visible candidate domain. Never select a global top K and then remove denied rows. |
| Hybrid | Pin source plans, weights, fusion rule, per-source budgets, and stable identity. | Fuse authorized ranks only. Deduplicate by declared resource identity. Fail on a missing required source. Pin the same scoring inputs across a cursor or invalidate it. |

Declare `ranking: "exact" | "bounded"` for hybrid search. Default to exact. An exact plan must exhaust the authorized sources or prove that the best possible unseen score cannot displace a returned hit, including ties. A budget alone cannot establish this. On exhaustion without proof return `INDEX_LIMIT`. Bounded fusion requires explicit request opt-in and a result identifying the fusion rule, source depths and bounded guarantee. Never report it as exact even when coverage is complete. Freeze the scoring domain and candidate depths for a continuation.

Use `search` instead of ordered bounds for ranked kinds. Publish the typed request schema in inspection. Return scores or distances only when their calculation meets the visibility rule. Break ties by stable row identity. A content match never grants access to an attachment or a referenced document.

### Diagnosing a failed spatial query

For WGS84, pass longitude first (−180 to 180) and latitude second (−90 to 90). A request outside these bounds returns `INDEX_INVALID_QUERY`. A visible row with an invalid point fails during ranking with `INDEX_EVALUATION_FAILED`. Skipping it could change the nearest result, so `failOnProjectionError: false` is invalid for this plan. Access checks exclude hidden inputs before ranking.

A valid numeric projection can still be an invalid point. In that case a [projection probe](./tooling.md#debugging-a-missing-hit) can report `failure: null`. Check the selected coordinates and their units in an authorized source or isolate the row in an offline preview. Correct the document and repeat the query. A caller-visible error does not include source values or a document ID.

### Reading a vector index with text

Give the host an encoder for each approved package plan and model. In this example the package exports `similarNotes`, a two-dimensional vector index with model `"topic"` and revision `"v3"`. The application supplies `topicV3`, the same pinned in-process encoder it uses to produce the stored coordinates.

```ts
import { ReactorBuilder } from "@powerhousedao/reactor"
import { bindPackageIndex, indexId } from "document-model"
import { similarNotes } from "./indexes/index.js"
import { topicV3 } from "./local-model.js"

const notes = bindPackageIndex("@example/notes", similarNotes)
const builder = new ReactorBuilder()
  .withModelIndexes({ packageName: "@example/notes", indexes: { similarNotes } })
  .withIndexPolicy({
    tenant: "editorial",
    revision: "3",
    embeddings: [{
      plan: indexId(notes),
      planDigest: notes.planDigest,
      model: "topic",
      revision: "v3",
      dimensions: 2,
      embed: (text, signal) => topicV3.embed(text, signal),
    }],
  })
```

After registering the document models and building a client, choose **one** input form per vector channel.

```ts
await client.read.queryIndex(notes, { search: { vector: [1, 0] } })
await client.read.queryIndex(notes, { search: { text: "release notes" } })
```

- The declaration pins the model artifact and preprocessing pipeline by model and immutable revision. The host passes well-formed, nonblank text unchanged (`identity-v1`). Return an ordinary number array, `Float32Array` or `Float64Array`. Ranking uses finite binary64 coordinates, rejects the zero vector and applies the plan’s normalization. A supplied `model`, `revision` or `metric` must match the handle. A revision change needs a new plan, approval and backfill.
- Treat the encoder as trusted host code. It runs after request admission and accepts only the text and an abort signal. Keep it deterministic, cancel on abort and never send, log or retain inputs. Discovery and explanation do not run it. Direct offline evaluation takes a vector. The host rejects missing capability even with zero rows. A malformed result or encoder failure produces `INDEX_UNAVAILABLE` without returning model internals.
- For live approvals, expose the current encoder list through `IndexHostPolicy.embeddings` and await the reconciliation callback registered through `onChange` before acknowledging an update. Removing an encoder withdraws the corresponding text option from inspection and explanation. A request that loses that capability before dispatch or release fails with `INDEX_CAPABILITY_MISSING`. An encoder already running can finish, but its result is discarded. With the same plan and storage policy, direct vector reads keep using the existing generation. Changing a vector model, revision or dimension requires a matching plan and a fresh approval.
- `signature.search` describes channel order, query shapes, units and vector requirements. `modes.textEmbeddings` contains the zero-based vector positions with local encoders. Position `0` denotes a standalone vector plan. Missing means no text conversion. In a hybrid query, send an array in the declared channel order and include `bounded: true` only for a bounded plan. An ordinary text channel always takes `{ text, mode }`.
- Each owner in a routed read must cover the requested slots. Every owner must supply identical coordinates before fusion. A live cursor binds the resolved coordinates, visible source values and fusion depths. A change invalidates it with `INDEX_CURSOR_STALE`. Hidden-only changes do not move it. A pinned snapshot retains the original ranking subject to fresh authorization.
- Naming an external ranking choice can authorize the **derived vector** under its approved input fields. Text sent to a vector slot stays local. Other hybrid channels, including ordinary text search, remain governed by the separate approval for `channels`.

## Provider approval and withdrawal

A registered provider can process only the data the host has approved for the declared purpose. Default to in-host processing. A host operator authorized for the tenant approves an exact destination, plan digest, model and field set, allowed containers, processing purpose, retention, location and deletion guarantees. Record the approver and policy revision. Source and drive policy can narrow or forbid a transfer. Apply restrictions to **all** contributing sources and applicable memberships. An allowed second path cannot undo a prohibition on export. No destination is permitted for device-local plans.

- **Indexing.** Export only the approved projection needed for this operation and an opaque resource reference. Treat vectors, snippets, metadata, derived values and filters as data. Never send host credentials, ACLs, caller identities, policy inputs or an entire document as incidental context. Keep the resource mapping and decision evidence at the host. A destination needing additional inputs requires separate approval for those fields and a compatible privacy boundary.
- **Requests.** Indexing approval does not cover search text, vectors or parameters supplied by a caller. Require separate host approval. Disclose a versioned choice in the admitted contract with its destination, purpose and input fields. A caller can opt in with `search.externalProcessing: "notes-query-v2"`. The value is an advertised policy name, never a provider address. Omission keeps request inputs in the host. Reject unadvertised choices with `INDEX_INVALID_QUERY`. Bind the choice to one destination and purpose revision and to the continuation. Changing either requires a new name and a fresh choice. A previously accepted choice cannot silently redirect a request. Require request-only processing with no retention, logging or secondary use by the provider.
- **Coverage.** Use an equivalent authorized in-host strategy for excluded data and combine under the same scoring and visibility rules. When coverage is impossible by design, refuse the affected mode with `INDEX_CAPABILITY_MISSING` based on declared policy and capabilities, even on an empty dataset. A hidden record cannot change the response or trigger a public error. A transient inability to prove an advertised result is `INDEX_UNAVAILABLE`. Never claim that a provider-only search exhausts an excluded partition.
- **Withdrawal.** Recheck authority before enqueue, dispatch, retry and publication, including after recovery. On opt-out, destination change, stricter policy or a move outside the approved domain, immediately stop new transfers and serving from affected copies. Fence in-flight results, invalidate cached responses and persist resource-specific deletion obligations. Use the [delivery and deletion protocol](#provider-delivery-and-recovery) through acknowledgement, including late arrivals. Allow deletion and reconciliation messages carrying only necessary opaque references. A source move can commit while cleanup remains pending. Never report provider cleanup complete on a local acknowledgement alone. A fresh approval cannot revive an old delivery.

## Provider delivery and recovery

Register each destination in the independent recovery inventory before first export. Keep it registered, even after retirement, until all erasure obligations are discharged. Require an approved channel with authenticated participants and confidentiality for exchanges. Keep service credentials outside package code and query inputs.

- **Delivery.** Commit an outbox record with the projection. Qualify it by store and provider incarnations, generation, partition, destination, approval revision and resource identity. Bind receipts to that approval. Preserve per-resource mutation ordering across approval changes or allocate a disjoint resource identity and drain the previous one. Assign a monotone mutation revision per resource, including for dependency-only edits, retractions and deletes. A document can yield many resources. Either replace its whole set atomically or retain the complete manifest and require acknowledgement of every part before publication. Deduplicate only identical retries. Reject conflicting contents at one revision. A delayed lower revision cannot supersede a delete or a newer value.
- **Proof.** Require durable acknowledgement of application and evidence that the serving snapshot includes it. An ingestion receipt alone cannot certify search visibility. Bind the query and response to a provider incarnation and snapshot. Verify the actual serving replica and its progress before release, including for zero hits. Use an unbroken applied prefix for the declared partition or exact receipt coverage. A highest observed sequence can hide holes. Enforce [visibility-scoped completeness](./queries.md#complete-reads-and-dependent-barriers) without waiting for denied work. For positive hits also verify resource revision, local receipt, liveness and current permission.
- **Concurrent refresh.** Keep the [serving registration](../../../packages/reactor/src/indexes/providers/delivery.ts) stable when both provider incarnation and replica are unchanged. A failed [confirmation](../../../packages/reactor/src/indexes/providers/serving.ts) may withdraw only the registration that the request used. A response tied to a superseded registration cannot confirm a replacement. Recheck the current approval and caller before returning a result.
- **Regression.** Check continuity on reconnect, promotion, activation and reads. On rollback, an unknown incarnation, holes in required coverage or a failed inventory check, fence the affected provider state. Use an equivalent authorized fallback or return `INDEX_UNAVAILABLE` for answers needing that state. Never certify absence from old acknowledgements. Reconcile against authoritative local receipts and the independent erasure record. Replay deletes before serving, rebuild missing or stale resources, verify statistics and reopen only a verified snapshot. An old provider acknowledgement cannot advance a new incarnation. A provider incapable of detecting a silent rollback must supply equivalent per-read evidence or fail admission.
- **Deletion.** Require a bounded restore horizon or proof that deleted data cannot reappear. Retain minimal, independently recoverable deletion fences through every possible restoration and late delivery. Refuse a provider unable to guarantee that a restore is quarantined until those fences apply. Suppress copies in caches, replicas, derived embeddings, highlights and scoring statistics. Require durable deletion and prevention of replay before reporting erasure. A restored provider must reapply relevant deletions even after an earlier successful acknowledgement.

## History, changes, and external facts

An explicit `source: "operations"` plan declares `history: "recorded" | "effective"`, event schema, model versions, time field, membership basis and correction policy. Use the [read-model replay contract](../../../packages/reactor/src/read-models/base-read-model.ts) and [settled watermark](../../../packages/reactor/src/catch-up/settled-watermark.ts). Event time comes from the declared source. Delivery and commit times can differ from event time.

1. Identify a recorded occurrence by origin store, store incarnation and log incarnation, document, branch, scope and local stream index. Bind the durable capture cursor to that incarnation. The [operation table](../../../packages/reactor/src/storage/migrations/001_create_operation_table.ts) distinguishes local positions. The [logical ID](../../../packages/shared/document-model/operations.ts) survives reshuffles and can recur. Deduplicate only redelivery of the same occurrence. Different contents at one position require reconciliation. A reset fences old cursors.
2. For a recorded audit, retain each occurrence with its origin, disposition and correction links, subject to disclosure and erasure. Two replicas can have different recorded histories. Require a chosen origin or identify every origin explicitly. Never silently collapse records by action ID.
3. For effective history, reconstruct the ordered stream including correction rows before filtering. Use the version's protocol for [positional skips](../../../packages/shared/document-model/operation-order.ts), [retractions and undo](../../../packages/shared/document-model/retraction.ts), denials and failed operations. Emit only authorized effective domain contributions. Never expose denied inputs in ordinary indexes. Resolve each logical stream at one authoritative owner for federation.
4. A reshuffle, late insert, undo, redo or retraction can change earlier results. Recompute from the earliest affected safe checkpoint or replay the whole stream if dependency reach is unknown. Replace removed and added contributions, reverse watches, affected time buckets and the progress receipt atomically, or publish a staged generation. An incomplete replay cannot assert absence. Verify the [effective stream fixture](../../../packages/reactor/test/integration/effective-stream-order.test.ts) after duplicate delivery and restart.

**Historical disclosure.** Require a versioned host policy for each history source, purpose, event projection and audience. Absent this capability, decline the history binding at registration. Default to current document, scope and field permissions **and** evidence that the current subject was entitled to the corresponding contribution at the event cut. Bind that decision to the authoritative stream position and a coordinated policy cut, including groups, field rules and membership at that position. A business date in the payload can select a reporting period but cannot establish entitlement. Recompute the applicable cut when effective history is corrected. A March grant alone does not authorize January activity. A host may explicitly grant retrospective access to an approved set of effective events, fields and dates for a named audience. That permission never overrides current access, erasure or a restriction on the historical content. Record the choice in the bound query and revalidate on every release.

Recorded occurrences require a separate audit audience and a field allowlist in addition to event-time entitlement. Audit admission alone gives no access to earlier occurrences. A retrospective audit grant must explicitly name the approved occurrences or event classes, fields, dates and audience. A retrospective grant for effective events never covers recorded occurrences. Normal history and audit plans both exclude raw denied inputs, credentials and auth state. A recorded audit may report an approved disposition. Apply [the ordinary decision order](./authorization.md#enforce-the-source-policy) to admission denial, individual event exclusion and unknown evidence. A proven event-level refusal removes that contribution before aggregation. A gap in required historical evidence returns `INDEX_UNAVAILABLE`, never a successful empty result.

**Drive membership.** For container-scoped historical plans require `membership: "current" | "atEvent"`. Current membership reclassifies eligible history on a move. Event membership binds the relationship and authorized path to a versioned cut at the event, including concurrent edge ordering. Require explicit cross-stream ordering evidence. A wall-clock comparison, processing-time [membership check](../../../apps/academy/evals/tasks/processor/solution/files/processors/book-counts/processor.ts) or the current relationship table alone cannot prove this. Re-evaluate affected events on corrected edges. Enforce present document access, requested container access and historical disclosure rules in both modes. Refuse `atEvent` on gaps or incomparable cuts.

A historical request specifies a justified per-stream cut or a supported coordinated snapshot. Reject a single ambiguous revision across documents. Require current authorization and the applicable historical disclosure policy. Current access alone cannot expose deleted content, past secrets, or raw action inputs. A missing cut, compacted history, or unverifiable policy returns an explicit unavailable result. Apply purge across historical materializations. Time buckets declare event time, calendar, time zone, interval boundaries, and late-event correction. Use half-open intervals by default.

### Group events in local time

Choose the time field explicitly. For example, a daily ledger can use an event's required `postedAt` field. Include the field in every selected event class and approve it for historical disclosure. The `bucket` option on `operations` adds `bucketStart` and `bucketEnd` to the event source. Select or group by these UTC instants.

```ts
import { historyBucketBounds, operations } from "document-model"

const businessDay = {
  calendar: "iso8601",
  timeZone: "America/New_York",
  interval: "day",
  bounds: "[)",
  late: "replay",
} as const

const posted = operations({
  ...ledgerHistory,
  events: { POST_ENTRY: ["postedAt", "units"] },
  time: { input: "postedAt" },
  bucket: businessDay,
})

const { bucketStart, bucketEnd } =
  historyBucketBounds("2024-11-03T12:00:00Z", businessDay)
```

Use `historyBucketBounds` with the same declaration to calculate lookup keys from a UTC instant. For a report keyed by `bucketStart`, use `eq: [bucketStart]` and supply the authorized history cut. Choose `hour`, `day`, `month` or `year`. The start belongs to the bucket and the end belongs to the next one. Replaying a late event puts it in its original civil period. Use the event's exact instant to decide which side of a clock change it belongs to. A day, month or year spans the contiguous instants carrying that local date, month or year. The New York day of November 3, 2024 starts at `04:00Z` and ends at `05:00Z` on November 4. It lasts 25 hours. **Hour buckets also split at offset changes.** The two occurrences of 1 a.m. on that day have separate keys, `05:00Z` and `06:00Z`. A half-hour change can produce a shorter bucket. A date skipped by a change of offset has no events.

The compiler pins the same bundled IANA rules as [calendar day keys](./model-indexes.md#temporal-keys) for named zones. The loader rejects an unknown zone or a missing or incompatible rules version. Recompile and rebuild affected indexes when changing that version. UTC plans need no time-zone data version. The host machine's local clock settings have no effect.

Represent externally changing data as versioned input documents or a registered source adapter with durable change capture, authorization, consistency, replay, and deletion semantics. A processor can supply such facts. Keep effects such as trigger execution in the [workflow runtime](../../../packages/reactor-workflow/src/reactor/workflow-triggers-read-model.ts). A rebuild cannot fire a workflow. Keep operation-specific private data in dedicated services such as the [privacy read model](../../../packages/reactor-privacy/src/read-model/subject-documents-read-model.ts). Apply [erasure](../../../packages/reactor-privacy/src/erasure/erasure-service.ts) to derived stores and caches as well.

## Extension and compatibility rules

An extension registers a stable kind, versioned declaration and query schemas, input dependencies, incremental and rebuild algorithms, deterministic comparator or score, result schema, authorization proof, deletion hook, diagnostic catalog, and reference fixtures. The host approves implementations. The compiler rejects unknown required features and unbounded expansion. No extension receives permission to weaken host policy. A custom processor remains appropriate for external effects or data sources that cannot satisfy these contracts.

A unique business key requires authoritative write admission, conflict handling across replicas, and a transactional reservation policy. Indexes may report visible duplicates. Reject `unique: true` as an enforcement request. Search absence, even after a consistency wait, cannot reserve a key. This applies to workflow upserts too.
