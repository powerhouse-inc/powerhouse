import type { LocalIndexLease, LocalIndexHost } from "../local.js";
import { PURGE_DOCUMENT } from "@powerhousedao/shared/document-model";
import { indexDigest } from "document-model";
import { sql, type Kysely } from "kysely";
import type { Database } from "../../core/types.js";
import { acquirePurgeLocks } from "../../storage/kysely/document-purges.js";
import { flushIndexStorage } from "../durability.js";
import { declareIndexWriter } from "../writer.js";
import {
  attach,
  claim,
  closeWriter,
  getIndexAdmission,
  localOrigin,
  setState,
  unavailable,
} from "./fence.js";
import { measureIndexRecovery } from "./inventory.js";
import type {
  IndexAdmission,
  IndexRecoveryCommit,
  IndexRecoveryContext,
  IndexRecoveryDatabase,
  IndexRecoveryEvidence,
  IndexRecoveryLease,
  IndexRecoveryPolicy,
  IndexRecoveryRequest,
} from "./types.js";

type Owner = IndexRecoveryDatabase["IndexRecovery"];
const current = new Map<
  string,
  { token: string; count: number; local?: LocalIndexLease }
>();

function named(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 4096 &&
    value.trim() === value &&
    !value.includes("\0")
  );
}

function position(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

function live(lease: IndexRecoveryLease) {
  try {
    return lease.signal.aborted === false && lease.isCurrent() === true;
  } catch {
    return false;
  }
}

function checkEvidence(evidence: IndexRecoveryEvidence, through: number) {
  for (const name of [
    "acceptedWrites",
    "erasures",
    "permissions",
    "placement",
    "providers",
    "writerCapabilities",
  ] as const) {
    const decision = evidence.decisions[name];
    if (decision.through !== through || !named(decision.proof)) unavailable();
  }
  for (const name of [
    "acceptedWrites",
    "erasures",
    "permissions",
    "placement",
    "snapshots",
  ] as const) {
    if (!named(evidence.inventory[name])) unavailable();
  }
  return indexDigest(evidence);
}

function verify(lease: IndexRecoveryLease, request: IndexRecoveryRequest) {
  if (
    !live(lease) ||
    lease.tenant !== request.tenant ||
    lease.store !== request.store ||
    lease.writer !== request.writer ||
    !position(lease.epoch) ||
    lease.epoch <= (request.previous?.epoch ?? 0) ||
    lease.drainedThrough !== lease.epoch - 1 ||
    !position(lease.latestDecision) ||
    lease.latestDecision < (request.previous?.through ?? 0) ||
    typeof lease.prepareErasure !== "function" ||
    typeof lease.confirmErasure !== "function" ||
    typeof lease.authorize !== "function" ||
    typeof lease.confirmWrite !== "function" ||
    typeof lease.recover !== "function" ||
    typeof lease.release !== "function"
  )
    unavailable();
  const rotated = lease.incarnation === request.incarnation;
  if (
    !rotated &&
    (!request.previous?.challenge ||
      lease.challenge !== request.previous.challenge ||
      lease.incarnation !== request.previous.incarnation)
  )
    unavailable();
  const owner: Owner = {
    tenant: request.tenant,
    store: request.store,
    writer: request.writer,
    incarnation: lease.incarnation,
    epoch: lease.epoch,
    through: lease.latestDecision,
    state: "recovering",
    challenge: null,
  };
  const expected = checkEvidence(lease.evidence, lease.latestDecision);
  return { owner, rotated, expected };
}

async function checkErasure(db: Kysely<Database>, tenant: string) {
  const pending = await db
    .selectFrom("IndexErasureIntent")
    .select("documentId")
    .where("tenant", "=", tenant)
    .limit(1)
    .executeTakeFirst();
  if (pending) unavailable();
  for (const table of [
    "DocumentSnapshot",
    "Keyframe",
    "IndexInput",
    "WriteIdentity",
    "SlugMapping",
  ] as const) {
    const residual = await db
      .selectFrom(table)
      .innerJoin(
        "document_purges as tombstone",
        "tombstone.documentId",
        `${table}.documentId`,
      )
      .select("tombstone.documentId")
      .limit(1)
      .executeTakeFirst();
    if (residual) unavailable();
  }
  for (const table of ["Operation", "operation_index_operations"] as const) {
    const residual = await db
      .selectFrom(table)
      .innerJoin(
        "document_purges as tombstone",
        "tombstone.documentId",
        `${table}.documentId`,
      )
      .select("tombstone.documentId")
      .where(sql<boolean>`action->>'type' is distinct from ${PURGE_DOCUMENT}`)
      .limit(1)
      .executeTakeFirst();
    if (residual) unavailable();
  }
}

async function finishErasures(db: Kysely<Database>, lease: IndexRecoveryLease) {
  for (;;) {
    const receipts = await db
      .selectFrom("IndexErasureReceipt")
      .innerJoin(
        "document_purges as marker",
        "marker.documentId",
        "IndexErasureReceipt.documentId",
      )
      .selectAll("IndexErasureReceipt")
      .select("marker.requestId as expected")
      .where("tenant", "=", lease.tenant)
      .where("completedAt", "is", null)
      .orderBy("IndexErasureReceipt.documentId")
      .limit(32)
      .execute();
    if (!receipts.length) return;
    if (receipts.some((row) => !row.confirmedAt)) await flushIndexStorage(db);
    for (const receipt of receipts) {
      if (
        !live(lease) ||
        receipt.providers ||
        !receipt.recovery ||
        receipt.requestId !== receipt.expected
      )
        unavailable();
      if (!receipt.confirmedAt) {
        await lease.confirmErasure(
          receipt.documentId,
          receipt.requestId,
          lease.signal,
        );
      }
      if (!live(lease)) unavailable();
      await db
        .updateTable("IndexErasureReceipt")
        .set({
          confirmedAt: receipt.confirmedAt ?? sql<Date>`clock_timestamp()`,
          completedAt: sql<Date>`clock_timestamp()`,
        })
        .where("tenant", "=", lease.tenant)
        .where("documentId", "=", receipt.documentId)
        .where("requestId", "=", receipt.requestId)
        .where("completedAt", "is", null)
        .execute();
    }
  }
}

async function reconcile(
  database: Kysely<Database>,
  owner: Owner,
  lease: IndexRecoveryLease,
  rotated: boolean,
  expected: string,
) {
  const lifecycle = new AbortController();
  const assertActive = () => {
    if (lifecycle.signal.aborted || !live(lease)) unavailable();
  };
  const pending = new Set<Promise<void>>();
  const through = Number(owner.through);
  const context: IndexRecoveryContext = {
    tenant: owner.tenant,
    store: owner.store,
    writer: owner.writer,
    incarnation: owner.incarnation,
    rotated,
    through,
    signal: lease.signal,
    restore(ids, apply) {
      assertActive();
      const task = database.transaction().execute(async (trx) => {
        await acquirePurgeLocks(trx, ids, "exclusive");
        const held = await trx
          .selectFrom("IndexRecovery")
          .select("writer")
          .where("tenant", "=", owner.tenant)
          .where("writer", "=", owner.writer)
          .where("state", "=", "recovering")
          .forShare()
          .executeTakeFirst();
        if (!held) unavailable();
        assertActive();
        await declareIndexWriter(trx, ids);
        await apply(trx);
        assertActive();
      });
      pending.add(task);
      return task.finally(() => pending.delete(task));
    },
  };
  let observed: IndexRecoveryEvidence;
  try {
    observed = await lease.recover(Object.freeze(context));
    if (
      pending.size ||
      !live(lease) ||
      checkEvidence(observed, through) !== expected
    )
      unavailable();
  } finally {
    lifecycle.abort();
    await Promise.allSettled(pending);
  }
  const inventory = await measureIndexRecovery(database, lease.signal);
  if (
    indexDigest(inventory) !== indexDigest(observed.inventory) ||
    checkEvidence(observed, through) !== expected
  )
    unavailable();
  await checkErasure(database, owner.tenant);
  await finishErasures(database, lease);
  if (!live(lease) || (await lease.authorize(through)) !== true || !live(lease))
    unavailable();
  await database.transaction().execute(async (trx) => {
    if (!(await setState(trx, owner, "recovering", "active"))) unavailable();
    if (rotated) {
      await trx
        .deleteFrom("IndexRecoveryWrite")
        .where("tenant", "=", owner.tenant)
        .execute();
    } else if (
      await trx
        .selectFrom("IndexRecoveryWrite")
        .select("reference")
        .where("tenant", "=", owner.tenant)
        .limit(1)
        .executeTakeFirst()
    )
      unavailable();
    if (!live(lease)) unavailable();
  });
  await flushIndexStorage(database);
  if (!live(lease)) unavailable();
}

function admission(
  database: Kysely<Database>,
  identity: {
    tenant: string;
    store: string;
    writer: string;
    incarnation: string;
    local?: LocalIndexLease;
  },
  protectedBy?: { owner: Owner; lease: IndexRecoveryLease },
): IndexAdmission {
  const key = JSON.stringify([identity.tenant, identity.store]);
  const token =
    protectedBy?.owner.writer ??
    (identity.local
      ? JSON.stringify([identity.incarnation, identity.local.epoch])
      : identity.incarnation);
  const previous = current.get(key);
  if (previous?.token !== token) previous?.local?.end();
  const session =
    previous?.token === token
      ? previous
      : { token, count: 0, local: identity.local };
  session.count++;
  current.set(key, session);
  let closing: Promise<void> | undefined;
  let revoked: Promise<boolean> | undefined;
  const revoke = () => {
    if (protectedBy && !revoked)
      revoked = setState(
        database,
        protectedBy.owner,
        "active",
        "recovering",
      ).catch(() => false);
  };
  protectedBy?.lease.signal.addEventListener("abort", revoke, { once: true });
  const active = () => {
    if (closing || revoked || current.get(key) !== session) return false;
    if (identity.local && !identity.local.current()) return false;
    if (!protectedBy || live(protectedBy.lease)) return true;
    revoke();
    return false;
  };
  const close = async (clean: boolean) => {
    identity.local?.end();
    if (--session.count === 0 && current.get(key) === session)
      current.delete(key);
    if (!protectedBy) return;
    const { owner, lease } = protectedBy;
    lease.signal.removeEventListener("abort", revoke);
    await revoked;
    let challenge: string | undefined;
    try {
      challenge = await closeWriter(
        database,
        owner,
        clean && !revoked && live(lease),
      );
    } finally {
      await lease.release(live(lease) ? challenge : undefined);
    }
  };
  const erasure =
    (method: "prepareErasure" | "confirmErasure") =>
    async (documentId: string, requestId: string, signal: AbortSignal) => {
      signal.throwIfAborted();
      if (!protectedBy || !active()) unavailable();
      await protectedBy.lease[method](documentId, requestId, signal);
      signal.throwIfAborted();
      if (!active()) unavailable();
    };
  const confirmWrite = async (
    commit: IndexRecoveryCommit,
    signal: AbortSignal,
  ) => {
    signal.throwIfAborted();
    if (!protectedBy || !active()) unavailable();
    const receipt = await protectedBy.lease.confirmWrite(commit, signal);
    signal.throwIfAborted();
    if (
      !active() ||
      receipt.reference !== commit.reference ||
      !named(receipt.proof) ||
      !position(receipt.through) ||
      receipt.through <= Number(protectedBy.owner.through)
    )
      unavailable();
    return receipt.through;
  };
  const handle: IndexAdmission = Object.freeze({
    tenant: identity.tenant,
    store: identity.store,
    writer: identity.writer,
    incarnation: identity.incarnation,
    ...(identity.local && { local: identity.local }),
    isCurrent: active,
    quarantine: revoke,
    close(clean = true) {
      return (closing ??= close(clean));
    },
    ...(protectedBy && {
      confirmWrite,
      prepareErasure: erasure("prepareErasure"),
      confirmErasure: erasure("confirmErasure"),
    }),
  });
  attach(database, handle);
  return handle;
}

async function acquire(
  database: Kysely<Database>,
  tenant: string,
  policy: Extract<IndexRecoveryPolicy, { mode: "protected" }>,
  host?: LocalIndexHost,
) {
  const previous = await database
    .selectFrom("IndexRecovery")
    .selectAll()
    .executeTakeFirst();
  if (
    !named(policy.storeId) ||
    (previous &&
      (previous.store !== policy.storeId || previous.tenant !== tenant))
  )
    unavailable();
  const request: IndexRecoveryRequest = Object.freeze({
    tenant,
    store: policy.storeId,
    writer: crypto.randomUUID(),
    incarnation: crypto.randomUUID(),
    ...(previous && {
      previous: Object.freeze({
        writer: previous.writer,
        incarnation: previous.incarnation,
        epoch: Number(previous.epoch),
        through: Number(previous.through),
        ...(previous.state === "closed" &&
          previous.challenge && { challenge: previous.challenge }),
      }),
    }),
  });
  const lease = await policy.authority.acquire(request);
  let admitted = false;
  try {
    const { owner, rotated, expected } = verify(lease, request);
    const device = await claim(database, request, owner, rotated, host);
    await reconcile(database, owner, lease, rotated, expected);
    if (device && !device.current()) unavailable();
    const handle = admission(
      database,
      { ...owner, local: device },
      { owner, lease },
    );
    admitted = true;
    return handle;
  } finally {
    if (!admitted && lease.writer === request.writer) await lease.release();
  }
}

export async function admitIndexStore(
  database: Kysely<Database>,
  tenant: string,
  policy: IndexRecoveryPolicy = { mode: "nonrestorable" },
  host?: LocalIndexHost,
): Promise<IndexAdmission> {
  try {
    if (!named(tenant) || getIndexAdmission(database)?.isCurrent())
      unavailable();
    if (policy.mode === "protected")
      return await acquire(database, tenant, policy, host);
    if (!["nonrestorable"].includes(policy.mode)) unavailable();
    const origin = await localOrigin(
      database,
      tenant,
      policy.reset === true,
      host,
    );
    await flushIndexStorage(database);
    if (origin.local && !origin.local.current()) unavailable();
    return admission(database, { ...origin, writer: "" });
  } catch {
    return unavailable();
  }
}
