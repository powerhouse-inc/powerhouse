import { lockIndexSources } from "../writer.js";
import {
  canonicalIndexJson,
  indexDigest,
  IndexQueryError,
  type IndexDependency,
  type OperationsBinding,
} from "document-model";
import {
  acquirePurgeLocks,
  findPurged,
} from "../../storage/kysely/document-purges.js";
import { captureStream } from "./capture.js";
import { encodedSize, HistoryProjection } from "./limits.js";
import { discloseEvent, limit, readFields, unavailable } from "./policy.js";
import { replayHistory, type ReplayedEvent } from "./replay.js";
import { assertOwner, visible, type HistorySession } from "./session.js";
import type { HistorySource } from "./types.js";

async function publish(
  session: HistorySession,
  source: HistorySource,
  documentId: string,
  events: readonly ReplayedEvent[],
) {
  const { generation, db, snapshot, visibility } = session;
  const { branch } = visibility.query;
  const { alias, binding } = source;
  const origin = canonicalIndexJson(session.origin);
  const position = events.length - 1;
  const data = events.map((event) => ({
    position: event.position.index,
    ordinal: event.position.ordinal,
    occurrence: event.position.occurrence,
    logicalId: event.position.logicalId,
    content: event.content,
    disposition: event.disposition,
    links: canonicalIndexJson(event.links),
    projected: event.projected,
  }));
  let bytes = 0;
  for (const row of data) {
    bytes += encodedSize(row);
    if (bytes > (session.policy.limits?.bytes ?? 16_777_216)) limit();
  }
  const receipt = indexDigest([
    origin,
    documentId,
    branch,
    alias,
    binding.scope,
    data,
  ]);
  await db.transaction().execute(async (trx) => {
    await acquirePurgeLocks(trx, [documentId], "shared");
    await lockIndexSources(trx, [documentId]);
    await assertOwner(trx, session);
    if ((await findPurged(trx, [documentId])).size) unavailable();
    const key = { generation, alias, branch, documentId, scope: binding.scope };
    const progress = { origin, position, through: snapshot.through, receipt };
    await trx
      .insertInto("IndexHistoryStream")
      .values({ ...key, ...progress, position: -1, through: 0, receipt: "" })
      .onConflict((conflict) =>
        conflict
          .columns(["generation", "alias", "branch", "documentId", "scope"])
          .doNothing(),
      )
      .execute();
    const prior = await trx
      .selectFrom("IndexHistoryStream")
      .selectAll()
      .where("generation", "=", generation)
      .where("alias", "=", alias)
      .where("branch", "=", branch)
      .where("documentId", "=", documentId)
      .where("scope", "=", binding.scope)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (prior.origin !== origin) unavailable();
    const existing = await trx
      .selectFrom("IndexHistoryEvent")
      .selectAll()
      .where("stream", "=", prior.id)
      .orderBy("position")
      .execute();
    let replace = prior.receipt !== receipt || existing.length !== data.length;
    for (const row of existing) {
      if (row.position > prior.position) unavailable();
      if (row.position > position) continue;
      const expected = data[row.position];
      if (row.content !== expected.content) unavailable();
      if (
        row.occurrence !== expected.occurrence ||
        row.logicalId !== expected.logicalId ||
        Number(row.ordinal) !== expected.ordinal ||
        row.disposition !== expected.disposition ||
        row.projected !== expected.projected ||
        row.links !== expected.links
      )
        replace = true;
    }
    if (prior.position > position || Number(prior.through) > snapshot.through) {
      if (
        session.cut.kind === "snapshot" &&
        Number(prior.through) <= snapshot.through
      )
        unavailable();
      return;
    }
    if (replace) {
      await trx
        .deleteFrom("IndexHistoryEvent")
        .where("stream", "=", prior.id)
        .execute();
      for (let offset = 0; offset < data.length; offset += 256) {
        session.signal.throwIfAborted();
        await trx
          .insertInto("IndexHistoryEvent")
          .values(
            data
              .slice(offset, offset + 256)
              .map((row) => ({ ...row, stream: prior.id })),
          )
          .execute();
      }
    }
    if (replace || Number(prior.through) !== snapshot.through) {
      await trx
        .updateTable("IndexHistoryStream")
        .set(progress)
        .where("id", "=", prior.id)
        .execute();
    }
  });
  return receipt;
}

function linksTo(links: readonly number[], known: Map<number, ReplayedEvent>) {
  for (const index of links) {
    const target = known.get(index);
    if (target) return target.itemId;
  }
  return null;
}

async function disclose(
  session: HistorySession,
  source: HistorySource,
  binding: OperationsBinding,
  events: readonly ReplayedEvent[],
  streamReceipt: string,
  result: HistoryProjection,
): Promise<void> {
  const { visibility, policy, signal, snapshot } = session;
  const { subject, query } = visibility;
  const { approval, columns } = source;
  const allowed = new Map<number, ReplayedEvent>();
  for (const event of events) {
    if (event.projected === null) continue;
    signal.throwIfAborted();
    const { position, disposition, eventType } = event;
    const reference = indexDigest([
      approval,
      subject,
      snapshot.id,
      snapshot.policyCut,
      position,
      disposition,
      streamReceipt,
      query.containers,
    ]);
    if (
      await discloseEvent(policy, {
        subject,
        approval,
        snapshot: snapshot.id,
        policyCut: snapshot.policyCut,
        containers: query.containers,
        signal,
        binding,
        position,
        reference,
        eventType,
        disposition,
        streamReceipt,
      })
    )
      allowed.set(position.index, event);
  }
  for (const event of allowed.values()) {
    if (!event.projected) throw new IndexQueryError("INDEX_INCOMPLETE");
    const { documentId, branch } = event.position;
    const values = readFields(event.projected);
    values.$id = documentId;
    values.$itemId = event.itemId;
    values.corrects = linksTo(event.links.corrects, allowed);
    values.correctedBy = linksTo(event.links.correctedBy, allowed);
    result.add({
      documentId,
      branch,
      itemId: event.itemId,
      columns: Object.fromEntries(
        columns.map((name) => [name, values[name] ?? null]),
      ),
    });
  }
}

export async function operationRows(
  session: HistorySession,
  source: HistorySource,
  dep: IndexDependency,
  binding: OperationsBinding,
) {
  const { db, visibility } = session;
  const { branch } = visibility.query;
  const result = new HistoryProjection(session);
  let after: string | undefined;
  for (;;) {
    session.signal.throwIfAborted();
    let select = db
      .selectFrom("DocumentSnapshot")
      .select("documentId")
      .where("documentType", "=", binding.documentType)
      .where("branch", "=", branch)
      .where("scope", "=", "header")
      .where("isDeleted", "=", false);
    if (after !== undefined) select = select.where("documentId", ">", after);
    const batch = await select.orderBy("documentId").limit(64).execute();
    const ids = batch
      .map((row) => row.documentId)
      .filter((id) => session.owns(id, dep));
    const purged = await findPurged(db, ids);
    await visibility.load(ids.filter((id) => !purged.has(id)));
    for (const id of ids) {
      if (purged.has(id) || !(await visible(session, source, dep, id)))
        continue;
      const stream = await captureStream(session, source, binding, id);
      if (!stream) continue;
      const events = replayHistory(binding, stream);
      const receipt = await publish(session, source, id, events);
      await disclose(session, source, binding, events, receipt, result);
    }
    if (batch.length < 64) return result.rows;
    after = batch.at(-1)?.documentId;
  }
}
