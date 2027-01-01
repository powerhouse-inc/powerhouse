import {
  defaultIndexLimits,
  indexDigest,
  indexHitPosition,
  indexHitRetentionBytes,
  IndexQueryError,
  type IndexLimits,
  type IndexHit,
  type NormalizedIndexQuery,
} from "document-model";
import { IndexCursorStore, indexRetentionBytes } from "./cursor-store.js";
import { v4 as uuid } from "uuid";
import type { ConsistencyToken } from "../shared/types.js";
import type { AuthorizationEvidence, IndexResult } from "./execution.js";
import type { ModelIndexReadModel } from "./read-model.js";

interface Position {
  readonly planBinding: string;
  readonly scoring?: string;
  readonly reader: string;
  readonly documents?: ReadonlySet<string>;
  readonly inherited?: ReadonlySet<string>;
  readonly binding: string;
  readonly generation: string;
  readonly expires: number;
  readonly last?: IndexHit;
  readonly offset: number;
  readonly proofs: readonly ConsistencyToken[];
  readonly snapshot?: IndexResult;
}
const withdrawn = new WeakSet<IndexResult>();
const vaults = new WeakMap<ModelIndexReadModel, IndexCursorStore<Position>>();
const charges = new WeakMap<
  IndexResult,
  { bytes: number; internalBytes: number }
>();

export type RetentionChange =
  | { kind: "purge"; documentId: string }
  | { kind: "reset" };
interface Listener {
  planBinding: string;
  notify: (change: RetentionChange) => void;
}
const observers = new WeakMap<ModelIndexReadModel, Set<Listener>>();

export function watchRetention(
  store: ModelIndexReadModel,
  planBinding: string,
  notify: Listener["notify"],
) {
  const listeners = observers.get(store) ?? new Set<Listener>();
  observers.set(store, listeners);
  const entry = { planBinding, notify };
  listeners.add(entry);
  return () => {
    listeners.delete(entry);
  };
}

export function indexEvidenceBytes(
  evidence: AuthorizationEvidence,
  extra?: unknown,
) {
  const { witnesses, cut, inheritance, ...data } = evidence;
  const receipts = witnesses.filter((row) => row.allowed);
  const retainedBytes = indexRetentionBytes([data, receipts, extra]);
  const internalBytes =
    receipts.length === witnesses.length && !cut && !inheritance
      ? retainedBytes
      : Math.max(retainedBytes, indexRetentionBytes([evidence, extra]));
  return { retainedBytes, internalBytes };
}

function charge(result: IndexResult) {
  let reservation = charges.get(result);
  if (!reservation) {
    const { retainedBytes, internalBytes } = indexEvidenceBytes(result);
    let privateKeys = 0;
    for (const hit of result.hits) privateKeys += indexHitRetentionBytes(hit);
    reservation = {
      bytes: retainedBytes + privateKeys,
      internalBytes: internalBytes + privateKeys,
    };
    charges.set(result, reservation);
  }
  return reservation;
}

export function cursorBinding(owner: string, query: NormalizedIndexQuery) {
  const { cursor: _, timeoutMs: __, ...semantic } = query;
  return indexDigest([owner, semantic]);
}

export function resume(
  store: ModelIndexReadModel,
  cursor: string,
  binding: string,
  generation: string,
  state: "delivered" | "proposed" = "delivered",
) {
  const position = vaults.get(store)?.get(cursor, state);
  if (
    !position ||
    position.expires <= Date.now() ||
    position.binding !== binding ||
    position.generation !== generation
  )
    throw new IndexQueryError("INDEX_CURSOR_STALE");
  if (state === "delivered") return position;
  if (!position.snapshot) throw new IndexQueryError("INDEX_CURSOR_STALE");
  return { ...position, offset: 0 };
}

export function savePosition(
  store: ModelIndexReadModel,
  reader: string,
  limits: IndexLimits = defaultIndexLimits,
  position: Omit<Position, "expires" | "reader"> &
    ({ last: IndexHit } | { last?: never; snapshot: IndexResult; offset: 0 }),
  replace?: string,
) {
  const { snapshot, last, inherited, ...info } = position;
  if (snapshot) assertRetained(snapshot);
  let vault = vaults.get(store);
  if (!vault) {
    vault = new IndexCursorStore<Position>();
    vaults.set(store, vault);
  }
  const id = uuid();
  const expires =
    snapshot?.cut?.expires ??
    Date.now() + (limits.snapshotLifetimeMs || limits.maxTimeoutMs);
  if (!last) {
    const value = { ...info, expires, reader };
    vault.hold(
      id,
      { ...value, snapshot },
      reader,
      indexRetentionBytes(value) + charge(snapshot).internalBytes + 128,
    );
    return id;
  }
  const key = indexHitPosition(last);
  const value = { ...info, last: key, expires, reader };
  const bytes = indexRetentionBytes(value) + indexHitRetentionBytes(key) + 128;
  const internalBytes =
    bytes + (inherited ? indexRetentionBytes(inherited) : 0);
  vault.set(
    id,
    { ...value, snapshot, inherited },
    {
      reader,
      limits,
      bytes,
      internalBytes,
      replace,
      defer: true,
      ...(snapshot && { pin: { identity: snapshot, ...charge(snapshot) } }),
    },
  );
  return id;
}

export function assertRetained(snapshot: IndexResult) {
  if (
    withdrawn.has(snapshot) ||
    (snapshot.cut && snapshot.cut.expires <= Date.now())
  )
    throw new IndexQueryError("INDEX_CURSOR_STALE");
}

export function withdrawSnapshot(
  store: ModelIndexReadModel,
  snapshot: IndexResult,
) {
  withdrawn.add(snapshot);
  const vault = vaults.get(store);
  if (!vault) return;
  for (const [key, item] of vault)
    if (item.snapshot === snapshot) vault.delete(key);
}

export function withdrawCursor(
  store: ModelIndexReadModel,
  key: string,
  binding: string,
) {
  const item = vaults.get(store)?.get(key);
  if (item?.snapshot && item.binding === binding)
    withdrawSnapshot(store, item.snapshot);
}

function signalRetention(
  store: ModelIndexReadModel,
  change: RetentionChange,
  planBinding?: string,
) {
  const listeners = observers.get(store);
  if (!listeners) return;
  if (change.kind === "reset" && planBinding === undefined)
    observers.delete(store);
  for (const listener of [...listeners]) {
    if (planBinding !== undefined && listener.planBinding !== planBinding)
      continue;
    try {
      void Promise.resolve(listener.notify({ ...change })).catch(() =>
        listeners.delete(listener),
      );
    } catch {
      listeners.delete(listener);
    }
  }
}

export function invalidatePositions(
  store: ModelIndexReadModel,
  documentId?: string,
) {
  const vault = vaults.get(store);
  if (vault)
    for (const [key, cursor] of vault) {
      const { snapshot } = cursor;
      if (
        documentId === undefined ||
        cursor.last?.documentId === documentId ||
        cursor.documents?.has(documentId) ||
        cursor.inherited?.has(documentId) ||
        snapshot?.inheritance?.documents.has(documentId) ||
        snapshot?.historyDocuments?.has(documentId) ||
        snapshot?.witnesses.some(
          (w) => w.allowed && w.documentId === documentId,
        )
      ) {
        if (snapshot) withdrawn.add(snapshot);
        vault.delete(key);
      }
    }
  if (documentId === undefined) vaults.delete(store);
  signalRetention(
    store,
    documentId === undefined
      ? { kind: "reset" }
      : { kind: "purge", documentId },
  );
}

export function invalidatePlanPositions(
  store: ModelIndexReadModel,
  planBinding: string,
) {
  const vault = vaults.get(store);
  if (vault)
    for (const [key, cursor] of vault) {
      if (cursor.planBinding !== planBinding) continue;
      if (cursor.snapshot) withdrawn.add(cursor.snapshot);
      vault.delete(key);
    }
  signalRetention(store, { kind: "reset" }, planBinding);
}

export function cursorFinalizer(
  store: ModelIndexReadModel,
  cursor?: string,
  previous?: string,
) {
  const vault = vaults.get(store);
  let settled = false;
  function status() {
    if (settled) return "settled";
    const position = cursor
      ? vault?.get(cursor, "proposed")
      : previous
        ? vault?.get(previous)
        : undefined;
    if (position && (!position.snapshot || !withdrawn.has(position.snapshot)))
      return "ready";
    return previous ? "stale" : "restart";
  }
  const finish = (delivered: boolean) => {
    if (settled || !vault) return;
    settled = true;
    if (cursor) {
      if (delivered) vault.commit(cursor);
      else vault.delete(cursor);
    } else if (previous && delivered) vault.consume(previous);
  };
  return Object.assign(finish, { status });
}

export function releasePosition(
  store: ModelIndexReadModel,
  cursor: string,
  owns: (reader: string, planBinding: string) => boolean,
) {
  const vault = vaults.get(store);
  const item = vault?.get(cursor);
  if (item && owns(item.reader, item.planBinding)) vault?.delete(cursor);
}

export function withdrawReader(store: ModelIndexReadModel, reader: string) {
  const vault = vaults.get(store);
  if (!vault) return;
  for (const [id, value] of vault.forReader(reader)) {
    if (value.snapshot) withdrawn.add(value.snapshot);
    vault.delete(id);
  }
}
