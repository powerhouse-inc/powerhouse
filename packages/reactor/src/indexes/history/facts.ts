import { isRecord } from "../records.js";
import { lockIndexSources } from "../writer.js";
import {
  canonicalIndexJson,
  indexDigest,
  IndexQueryError,
  normalizeIndexScalar,
  type ExternalFactBinding,
  type IndexDependency,
} from "document-model";
import type { Selectable } from "kysely";
import type { Database } from "../../core/types.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../../storage/kysely/document-purges.js";
import {
  adapterFor,
  integer,
  isList,
  limit,
  named,
  readFields,
  unavailable,
} from "./policy.js";
import { encodedSize, HistoryProjection } from "./limits.js";
import { queueHistoryPurge } from "./purge.js";
import type { FactEvidence } from "./schema.js";
import {
  assertOwner,
  throughFor,
  visible,
  type HistorySession,
} from "./session.js";
import type {
  ExternalFactAdapter,
  ExternalFactChange,
  ExternalFactRequest,
  HistorySource,
  IndexHistoryPolicy,
} from "./types.js";

interface Fact {
  readonly documentId: string;
  readonly factId: string;
  readonly revision: number;
  readonly sequence: number;
  readonly fields: string | null;
}
type Cursor = Selectable<Database["IndexFactCursor"]>;
interface Capture {
  readonly facts: Map<string, Fact>;
  readonly prior?: Cursor;
  readonly repair?: boolean;
  through: number;
  receipt: string;
}

export function initialFactReceipt(
  tenant: string,
  branch: string,
  adapter: string,
  version: number,
  incarnation: string,
): string {
  return indexDigest([
    "powerhouse.external-facts/v1",
    tenant,
    branch,
    adapter,
    version,
    incarnation,
  ]);
}
export function nextFactReceipt(
  previous: string,
  change: ExternalFactChange,
): string {
  return indexDigest([previous, change]);
}

export function inventory(facts: Iterable<Fact>): string {
  return indexDigest([...facts].sort((a, b) => a.sequence - b.sequence));
}
export function factCheckpoint(source: FactEvidence): string {
  return indexDigest([
    "powerhouse.fact-checkpoint/v1",
    source.origin,
    source.tenant,
    source.adapter,
    source.version,
    source.revision,
    source.alias,
    source.branch,
    source.incarnation,
    Number(source.through),
    source.receipt,
    source.inventory,
  ]);
}
function key(fact: Fact | ExternalFactChange): string {
  return canonicalIndexJson([fact.documentId, fact.factId]);
}
function normalize(
  binding: ExternalFactBinding,
  change: ExternalFactChange,
): Fact {
  const { documentId, factId, revision, sequence } = change;
  const identity = { documentId, factId, revision, sequence };
  if (
    !named(documentId) ||
    !named(factId) ||
    !integer(sequence, 1) ||
    !integer(revision, 1)
  )
    unavailable();
  if (change.kind === "delete" && !Object.hasOwn(change, "fields"))
    return { ...identity, fields: null };
  if (change.kind !== "put" || !isRecord(change.fields)) unavailable();
  if (
    Object.keys(change.fields).some(
      (name) => !Object.hasOwn(binding.fields, name),
    )
  )
    unavailable();
  try {
    const values = Object.entries(binding.fields).map(([name, field]) => [
      name,
      normalizeIndexScalar(
        field,
        Object.hasOwn(change.fields, name) ? change.fields[name] : null,
      ),
    ]);
    return {
      ...identity,
      fields: canonicalIndexJson(Object.fromEntries(values)),
    };
  } catch {
    return { ...identity, fields: "" };
  }
}

async function restore(
  session: HistorySession,
  alias: string,
  request: ExternalFactRequest,
  adapter: ExternalFactAdapter,
): Promise<Capture> {
  const { tenant, branch, binding, cut } = request;
  const capture: Capture = {
    through: 0,
    receipt: initialFactReceipt(
      tenant,
      branch,
      binding.adapter,
      binding.adapterVersion,
      cut.incarnation,
    ),
    facts: new Map(),
  };
  return session.db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const prior = await trx
        .selectFrom("IndexFactCursor")
        .selectAll()
        .where("generation", "=", session.generation)
        .where("alias", "=", alias)
        .where("branch", "=", branch)
        .executeTakeFirst();
      if (!prior) return capture;
      if (
        prior.tenant !== tenant ||
        prior.adapter !== binding.adapter ||
        prior.version !== binding.adapterVersion ||
        prior.revision !== adapter.revision ||
        prior.origin !== canonicalIndexJson(session.origin)
      )
        unavailable();
      if (prior.incarnation !== cut.incarnation) return { ...capture, prior };
      if (
        Number(prior.through) > cut.through ||
        (Number(prior.through) === cut.through && prior.receipt !== cut.receipt)
      )
        unavailable();
      const cap = session.policy.limits?.facts ?? 100_000;
      const rows = await trx
        .selectFrom("IndexFact")
        .select(["documentId", "factId", "sequence", "revision", "fields"])
        .where("cursor", "=", prior.id)
        .orderBy("sequence")
        .limit(cap + 1)
        .execute();
      if (rows.length > cap) limit();
      const facts = rows.map((row) => ({
        ...row,
        sequence: Number(row.sequence),
        revision: Number(row.revision),
      }));
      if (
        !prior.inventory ||
        inventory(facts) !== prior.inventory ||
        prior.checkpoint !== factCheckpoint(prior)
      )
        return { ...capture, prior, repair: true };
      for (const fact of facts) capture.facts.set(key(fact), fact);
      return {
        ...capture,
        prior,
        through: Number(prior.through),
        receipt: prior.receipt,
      };
    });
}

async function advance(
  policy: IndexHistoryPolicy,
  adapter: ExternalFactAdapter,
  request: ExternalFactRequest,
  capture: Capture,
) {
  const { signal, cut, binding } = request;
  const max = policy.limits?.facts ?? 100_000;
  let mutations = 0;
  let bytes = 0;
  while (capture.through < cut.through) {
    signal.throwIfAborted();
    const after = capture.through;
    const size = Math.min(256, cut.through - after);
    const batch = await adapter.read({ ...request, after, limit: size });
    if (
      batch.incarnation !== cut.incarnation ||
      !isList(batch.changes) ||
      !batch.changes.length ||
      batch.changes.length > size + 1
    )
      unavailable();
    let previous = batch.previous;
    for (const change of batch.changes) {
      if (++mutations > max) limit();
      bytes += encodedSize(change);
      if (bytes > (policy.limits?.bytes ?? 16_777_216)) limit();
      const receipt = nextFactReceipt(previous, change);
      if (change.sequence === capture.through && receipt === capture.receipt) {
        previous = receipt;
        continue;
      }
      if (
        previous !== capture.receipt ||
        change.sequence !== capture.through + 1 ||
        change.sequence > cut.through
      )
        unavailable();
      const fact = normalize(binding, change);
      const identity = key(fact);
      const old = capture.facts.get(identity);
      if (old && old.revision >= fact.revision) unavailable();
      capture.facts.set(identity, fact);
      if (capture.facts.size > max) limit();
      capture.through = fact.sequence;
      capture.receipt = receipt;
      previous = receipt;
    }
    if (capture.through === after) unavailable();
  }
  if (
    capture.receipt !== cut.receipt ||
    (await adapter.verify(request)) !== true
  )
    unavailable();
  let storedBytes = 0;
  for (const fact of capture.facts.values()) {
    storedBytes += encodedSize(fact);
    if (storedBytes > (policy.limits?.bytes ?? 16_777_216)) limit();
  }
}

export async function replayFacts(
  policy: IndexHistoryPolicy,
  binding: ExternalFactBinding,
  source: FactEvidence,
  signal: AbortSignal,
) {
  const adapter = adapterFor(policy, binding);
  const { tenant, branch, incarnation, receipt } = source;
  if (
    adapter.name !== source.adapter ||
    adapter.version !== source.version ||
    adapter.revision !== source.revision
  )
    unavailable();
  const cut = { incarnation, through: Number(source.through), receipt };
  const request = { tenant, branch, binding, signal, cut };
  if ((await adapter.verify(request)) !== true) unavailable();
  const capture: Capture = {
    through: 0,
    receipt: initialFactReceipt(
      tenant,
      branch,
      adapter.name,
      adapter.version,
      incarnation,
    ),
    facts: new Map(),
  };
  await advance(policy, adapter, request, capture);
  return [...capture.facts.values()];
}

async function publish(
  session: HistorySession,
  alias: string,
  request: ExternalFactRequest,
  adapter: ExternalFactAdapter,
  capture: Capture,
) {
  const { db, generation, signal } = session;
  const { tenant, branch, cut } = request;
  const { prior, through, receipt, facts } = capture;
  const origin = canonicalIndexJson(session.origin);
  const identity = {
    tenant,
    adapter: adapter.name,
    version: adapter.version,
    revision: adapter.revision,
    incarnation: cut.incarnation,
  };
  const ids = [...new Set([...facts.values()].map((fact) => fact.documentId))];
  await db.transaction().execute(async (trx) => {
    await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(trx, ids);
    await assertOwner(trx, session);
    const purged = await findPurged(trx, ids);
    if (purged.size) {
      const late = new Set<string>();
      for (const [key, fact] of facts) {
        if (!purged.has(fact.documentId)) continue;
        if (
          !prior ||
          prior.incarnation !== cut.incarnation ||
          fact.sequence > Number(prior.through)
        )
          late.add(fact.documentId);
        facts.delete(key);
      }
      for (const documentId of late) {
        const marker = await trx
          .selectFrom("document_purges")
          .select("requestId")
          .where("documentId", "=", documentId)
          .executeTakeFirstOrThrow();
        await queueHistoryPurge(trx, {
          ...identity,
          documentId,
          requestId: marker.requestId,
        });
      }
    }
    const evidence = {
      alias,
      branch,
      through,
      receipt,
      origin,
      inventory: inventory(facts.values()),
      ...identity,
    };
    const progress = { ...evidence, checkpoint: factCheckpoint(evidence) };
    await trx
      .insertInto("IndexFactCursor")
      .values({ generation, ...progress })
      .onConflict((conflict) =>
        conflict.columns(["generation", "alias", "branch"]).doNothing(),
      )
      .execute();
    const current = await trx
      .selectFrom("IndexFactCursor")
      .selectAll()
      .where("generation", "=", generation)
      .where("alias", "=", alias)
      .where("branch", "=", branch)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const same =
      current.receipt === receipt &&
      current.checkpoint === progress.checkpoint &&
      current.inventory === progress.inventory &&
      current.origin === origin &&
      current.incarnation === cut.incarnation &&
      Number(current.through) === through;
    if (
      prior &&
      (current.id !== prior.id ||
        current.receipt !== prior.receipt ||
        current.inventory !== prior.inventory) &&
      !same
    )
      unavailable();
    if (!prior && !same) unavailable();
    if (
      same &&
      !capture.repair &&
      prior?.inventory === progress.inventory &&
      prior.receipt === receipt
    )
      return;
    const retained = ids.filter((documentId) => !purged.has(documentId));
    for (let i = 0; i < retained.length; i += 256) {
      signal.throwIfAborted();
      await trx
        .insertInto("IndexHistoryCopy")
        .values(
          retained
            .slice(i, i + 256)
            .map((documentId) => ({ ...identity, documentId })),
        )
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }
    await trx
      .deleteFrom("IndexFact")
      .where("cursor", "=", current.id)
      .execute();
    const next = [...facts.values()];
    for (let i = 0; i < next.length; i += 256) {
      signal.throwIfAborted();
      await trx
        .insertInto("IndexFact")
        .values(
          next
            .slice(i, i + 256)
            .map((fact) => ({ ...fact, cursor: current.id })),
        )
        .execute();
    }
    await trx
      .updateTable("IndexFactCursor")
      .set(progress)
      .where("id", "=", current.id)
      .execute();
  });
}

export async function factRows(
  session: HistorySession,
  source: HistorySource,
  dep: IndexDependency,
  binding: ExternalFactBinding,
) {
  const { visibility, policy, snapshot, signal, origin } = session;
  const { query, subject } = visibility;
  const { branch, containers } = query;
  const { alias, approval, columns } = source;
  const adapter = adapterFor(policy, binding);
  const cut = snapshot.facts?.[alias];
  if (
    !cut ||
    !named(cut.incarnation) ||
    !integer(cut.through) ||
    !named(cut.receipt)
  )
    unavailable();
  const request = { tenant: origin[0], branch, binding, cut, signal };
  if ((await adapter.verify(request)) !== true) unavailable();
  const capture = await restore(session, alias, request, adapter);
  await advance(policy, adapter, request, capture);
  await publish(session, alias, request, adapter, capture);
  const result = new HistoryProjection(session);
  const facts = [...capture.facts.values()].sort(
    (a, b) => a.sequence - b.sequence,
  );
  for (const fact of facts) {
    if (fact.fields === null && session.cut.kind === "snapshot") continue;
    const { documentId, factId, revision, sequence } = fact;
    if (!(await visible(session, source, dep, documentId))) continue;
    const verdict = await adapter.authorize({
      binding,
      subject,
      approval,
      snapshot: snapshot.id,
      policyCut: snapshot.policyCut,
      containers,
      cut,
      documentId,
      factId,
      revision,
      sequence,
      branch,
      signal,
    });
    if (verdict === "deny") continue;
    if (verdict !== "allow") unavailable();
    const through = throughFor(session, source, documentId);
    if (through !== undefined && (through < sequence || through > cut.through))
      unavailable();
    if (fact.fields === null) continue;
    if (!fact.fields) throw new IndexQueryError("INDEX_INCOMPLETE");
    const values = readFields(fact.fields);
    const itemId = indexDigest([
      binding.adapter,
      binding.adapterVersion,
      documentId,
      branch,
      factId,
    ]);
    values.$id = documentId;
    values.$itemId = itemId;
    result.add({
      documentId,
      branch,
      itemId,
      columns: Object.fromEntries(columns.map((name) => [name, values[name]])),
    });
  }
  return result.rows;
}
