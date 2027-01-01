import type { IndexLocalWriter } from "../core/local-worker.js";
import { indexDigest, IndexQueryError, type IndexHandle } from "document-model";
import { sql, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import { indexSchema } from "../storage/migrations/index-schema.js";
import type { AuthSubject } from "@powerhousedao/shared/document-model";
import type { IndexHostPolicy } from "./catalog.js";

export type LocalIndexHost = Pick<IndexHostPolicy, "local" | "tenant">;

export interface IndexLocalIdentity {
  readonly tenant: string;
  readonly user: string;
  readonly device: string;
  readonly incarnation: string;
  readonly session: string;
}

export interface LocalIndexLease {
  readonly identity: IndexLocalIdentity;
  readonly owner: string;
  readonly epoch: string;
  readonly signal: AbortSignal;
  end(): void;
  current(): boolean;
  owns(subject: AuthSubject): boolean;
  ready(handle: IndexHandle): boolean;
}

function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

// The source key contains no owner. A physical store can never change owners,
// even if every local index was uninstalled or its generations were retired.
export async function claimLocalPartition(
  trx: Transaction<Database>,
  tenant: string,
  host?: LocalIndexHost,
): Promise<LocalIndexLease | undefined> {
  const stored = await trx
    .selectFrom("IndexLocalPartition")
    .selectAll()
    .executeTakeFirst();
  const local = host?.local;
  if (!local) {
    if (stored) unavailable();
    return;
  }
  const { user, device, incarnation, session, signal } = local;
  if (
    ![user, device, incarnation, session].every(
      (s) =>
        typeof s === "string" &&
        s.length > 0 &&
        s.length <= 4096 &&
        s.trim() === s &&
        !s.includes("\0"),
    ) ||
    !(signal instanceof AbortSignal) ||
    signal.aborted !== false ||
    typeof local.isCurrent !== "function" ||
    typeof local.ready !== "function"
  )
    unavailable();
  const stop = new AbortController();
  const lifetime = AbortSignal.any([stop.signal, signal]);
  function current() {
    if (lifetime.aborted) return false;
    try {
      if (
        host?.tenant === tenant &&
        host.local === local &&
        local &&
        local.user === user &&
        local.device === device &&
        local.incarnation === incarnation &&
        local.session === session &&
        local.signal === signal &&
        !signal.aborted &&
        local.isCurrent() === true
      )
        return true;
    } catch {
      // An ownership check cannot be retried inside a session that lost its proof.
    }
    stop.abort();
    return false;
  }
  if (!current()) unavailable();
  const owner = indexDigest([tenant, user, device, incarnation]);
  if (stored) {
    if (stored.retired || stored.owner !== owner) unavailable();
  } else {
    const schema = indexSchema(trx);
    const { rows } = await sql<{
      used: boolean;
    }>`select exists(select from ${schema}."IndexBarrierOrigin")
     or exists(select from ${schema}."Operation")
     or exists(select from ${schema}."Keyframe")
     or exists(select from ${schema}."DocumentSnapshot") as used`.execute(trx);
    if (rows[0].used) unavailable();
  }
  const record = await trx
    .insertInto("IndexLocalPartition")
    .values({ singleton: true, owner, epoch: 1, retired: false })
    .onConflict((c) =>
      c
        .column("singleton")
        .doUpdateSet({ epoch: sql<string>`"IndexLocalPartition".epoch+1` })
        .where("IndexLocalPartition.owner", "=", owner)
        .where("IndexLocalPartition.retired", "=", false),
    )
    .returning("epoch")
    .executeTakeFirstOrThrow();
  if (!current()) unavailable();
  return Object.freeze({
    identity: Object.freeze({ tenant, user, device, incarnation, session }),
    owner,
    epoch: String(record.epoch),
    signal: lifetime,
    end: () => stop.abort(),
    current,
    owns(subject: AuthSubject) {
      try {
        return current() && local.isCurrent(subject) === true && current();
      } catch {
        return false;
      }
    },
    ready(handle: IndexHandle) {
      if (!current()) return false;
      try {
        return local.ready(handle) === true && current();
      } catch {
        return false;
      }
    },
  });
}

const writers = new WeakMap<LocalIndexLease, IndexLocalWriter>();

export function localIndexWriter(lease: LocalIndexLease): IndexLocalWriter {
  if (!lease.current() || typeof SharedArrayBuffer === "undefined")
    unavailable();
  const existing = writers.get(lease);
  if (existing) return existing;
  const stopped = new Int32Array(
    new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT),
  );
  const writer = Object.freeze({
    owner: lease.owner,
    epoch: lease.epoch,
    stopped,
  });
  lease.signal.addEventListener("abort", () => Atomics.store(stopped, 0, 1), {
    once: true,
  });
  writers.set(lease, writer);
  return writer;
}
