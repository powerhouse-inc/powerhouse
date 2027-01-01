# Reactor router

`RoutingReactorClient` presents one Reactor client over named backends. Document and drive operations use the routing table. For managed model indexes, the host supplies a separate allowlist and authoritative placement evidence.

## Enable managed reads

Configure `RoutingClientOptions.indexes` on the trusted host. Leave it unset for a client without managed queries. Keep the coordinating client alive for the lifetime of its cursors and subscriptions.

```ts
import { supportsModelIndexes } from "@powerhousedao/reactor";
import {
  RoutingReactorClient,
  type RoutableBackendConfig,
  type RoutingIndexOptions,
} from "@powerhousedao/reactor-router";

export function openReports(
  backends: readonly RoutableBackendConfig[],
  indexes: RoutingIndexOptions,
) {
  const router = new RoutingReactorClient(backends, { indexes });
  const read = router.read;
  if (!supportsModelIndexes(read)) throw new Error("Managed reads unavailable");
  return { read, write: router.write };
}
```

Call `read.inspectIndexes()` to discover the admitted version 1 signatures, page and deadline limits, consistency modes, snapshot support and subscription availability. Use the compiled handle with `read.queryIndex(handle, options)` or `read.explainIndex(handle, options, probe)`. Query results report coverage and partial failures independently. A complete absence check requires strict failure handling and exhaustion at a single cut. Use `snapshot: true` from page one for a multi-page decision.

## Host responsibilities

- Bind `host`, `route`, `tenant` and each publication to the approved global plans and exact backend names. Keep compiled plans and owner addresses in host configuration. Local plans stay on their originating host.
- Have `caller()` resolve the current verified subject, session binding, tenant, expiry in epoch milliseconds and access decisions. Preserve an absent app key. Return `undefined` on loss of the calling context.
- Each owner implements `authorizeTransfer`. The first check admits the signature. A second delegation carries the normalized query. Authorize the requesting host, operation, dependencies, publication, caller, tenant and deadline. Return current local access for the delegated subject and binding, return `false` for refusal, and signal an error for missing evidence.
- In-process owners use Reactor's bound index partitions. A custom `bind` must provide a trusted partition with the same contract. Apply the supplied access and placement gates before transfer. Include failures and all relevant contributions, retain evidence for negative decisions and recheck access, liveness, membership and proof coverage before release. The coordinator evaluates globally over this authorized set. Size the host for the whole eligible partition.
- `placement.capture` supplies the authoritative owner set and epoch. Its `current()` must detect a superseded decision. Return `INDEX_INPUT_WITHDRAWN` only for a verified departure or erasure. An unknown owner blocks the answer. `setPlacement` affects ordinary document routing only.
- Provide `watch` for live mode. Observe policy, session, placement and container changes through handoff. Signal `purge`, `reset` or `unavailable` for erasure, local state loss or loss of change coverage. On invalidation, discard the old view and establish a new subscription. Registrations are one-shot and unsubscribe is idempotent.
- External processing requires an explicit request and identical participant disclosures. Supply a shared `providerApproval` fingerprint only when the destination, policy, consent and delivery guarantees agree. Return `false` to withhold the choice.

### Policy changes during a read

A decision can change while another owner is answering. Supply synchronous, side-effect-free revision callbacks for every mutable authority. Return a nonempty string or nonnegative safe integer that changes with the decision inputs and never goes back to a previous value, even if access is restored. Keep it stable across repeated checks. The router compares these values before handing off results, including explanations and live subscriptions.

| Decision | Revision to provide |
| --- | --- |
| Caller admission or document access | `authorizationRevision()` on the access returned by `caller()` |
| Owner transfer or external processing approval | `owner.authorizationRevision(delegation)` |
| Local access after delegation | `authorizationRevision()` on the grant returned by `authorizeTransfer` |

If one service makes all three decisions, use its revision for each. Only omit a callback when the corresponding inputs cannot change during release. Continue to provide `watch` for changes between releases.

A custom owner with a mutable catalog must capture its revision on binding. Return `catalogCurrent()` on the reader and partition, covering capability changes even when the generation stays the same. For an in-process reader, `captureIndexCatalogRevision(bound)` supplies this check. Forward the fifth argument to `partition.read(proofs, owns, intent, probe, transferCurrent)`. Immediately before every provider request check that the supplied `transferCurrent()` still returns true. Stop on a stale decision or a failed check.

Each in-process owner records the storage decisions behind a partition when its `revalidate` runs. The router confirms them after the last route admission, under that same delegation. During revalidation a custom owner can register `access.observeRelease?.(confirm, current)` for decisions made by a separate store.

- Keep `confirm(signal)` bound to the original evidence. The router may call it more than once. Honor cancellation and read only the state needed to check those decisions. Resolve to `true` only if they still hold, return `false` to require a fresh decision, or throw `INDEX_UNAVAILABLE` if the store cannot confirm them. A change to an ordinary sort key alone leaves the permissions unchanged.
- Provide a synchronous `current()` for expiry or a live authority revision that can change while other owners finish. It must check the original evidence without side effects. The router samples these guards together before handing off the page. A failed check leaves the previous cursor available for a retry while it remains valid.

**Custom owner requirement.** Cover every mutable decision through handoff. A store pinned through delivery can rely on `confirm` alone. An owner with mutable grants needs an authoritative revision or equivalent guard. If the owner reports a stale grant as current and supplies no evidence, the router cannot observe the change.

## Continuations and snapshots

Inspect `limits.maxCursors`, `limits.maxPinnedSnapshots`, `limits.maxCursorBytes` and `limits.snapshotLifetimeMs` for the effective budget per reader and plan. Each position counts separately. Continuing a snapshot shares its original cut and expiry. Session expiry can end a continuation earlier.

At capacity, a successful continuation can replace its input cursor. Use the new cursor for the next request. Starting another traversal cannot evict an independent cursor. If the next page still exceeds the reader budget, `INDEX_LIMIT` leaves earlier positions usable. The host can also set global `maxCursors` and `maxCursorBytes` on `RoutingIndexOptions`. Exhaustion across readers returns `INDEX_UNAVAILABLE`.

Built-in Reactor owners supply retention accounting and purge events. A custom partition must report a conservative `retainedBytes` estimate for authorized evidence held in addition to its returned inputs, including state captured by callbacks. When private evidence raises the physical cost, provide the total in `internalBytes` as well. Include only authorized state in the reader budget. The router refuses snapshots without a valid estimate.

On both live and pinned reads, list additional authorized dependencies such as drives in `retainedDocuments` for purge matching. Put private policy dependencies, including ancestors used for inherited permissions, in `retainedAuthority` and include their storage in `internalBytes` only. The router tracks each declared dependency, even when the query omits it. A purge during capture causes a fresh read. A later purge retires the affected cursors.

For both live and pinned cursors, deliver purges and resets synchronously through the host's `watch` or each partition's `watchRetention` before acknowledging them to writers. A live query can finish on a single page without a feed. After `INDEX_CURSOR_STALE`, restart the traversal from the first page and discard any accumulated results.

## Ownership and write proofs

`IndexOwnership` coordinates registration, staging, fencing, catch-up, departure, arrival and withdrawal. Persist its compare-and-swap journal outside the moving stores for recovery. Each participant must check `current()` when committing its local step, apply the transition and index invalidations atomically, and replay the same receipt for a repeated request ID. Record every copy before transfer. Resume incomplete decisions with `recover`. A purge takes priority over a move and retains cleanup obligations for former holders.

The default in-process barrier coordinator requires every owner to verify each supplied proof. For independent stores, configure `IndexBarrierCoordinator` with the origin databases. Mark an obligation irrelevant only with authoritative evidence covering the occurrence and all effects on that owner's readable inputs. Use `write.combineWriteTokens` for multiple receipts. A managed request carrying an unextended token fails with `INDEX_CAPABILITY_MISSING`.

`MemoryIndexOwnershipJournal`, the default barrier journal and the cursor store hold process-local state. Supply durable ownership and barrier journals when decisions or proof references must survive restart. Lost cursor state requires a new first page. The default cursor capacity is 1,024 positions per router, bounded by the negotiated lifetime and caller expiry.
