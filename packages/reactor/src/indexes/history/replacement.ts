import { lockIndexSources } from "../writer.js";
import { canonicalIndexJson, indexDigest } from "document-model";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../../storage/kysely/document-purges.js";
import type { InstalledIndex } from "../catalog.js";
import {
  changeKey,
  changes,
  lockReplacement,
  postpone,
  readyToSwap,
  scanExtensions,
  type ExtensionProgress,
  type Replacement,
} from "../extension-replacement.js";
import type { ExtensionChange } from "../providers/schema.js";
import { withDeadline } from "../request.js";
import { factCheckpoint, inventory, replayFacts } from "./facts.js";
import { encodedSize } from "./limits.js";
import { adapterFor, historySources } from "./policy.js";
import { historyDomains, removeCursor, removeStream } from "./retirement.js";
import type { IndexHistoryPolicy } from "./types.js";

interface Transfer {
  readonly documents: readonly string[];
  readonly origin?: string;
  publish(trx: Transaction<Database>): Promise<boolean>;
}

function fitsHistoryLimit(
  items: readonly unknown[],
  policy?: IndexHistoryPolicy,
) {
  let remaining = policy?.limits?.bytes ?? 16_777_216;
  for (const item of items) {
    remaining -= encodedSize(item);
    if (remaining < 0) return false;
  }
  return true;
}

async function streamTransfer(
  db: Kysely<Database>,
  previous: string,
  row: ExtensionChange,
  policy?: IndexHistoryPolicy,
): Promise<Transfer | undefined> {
  const cap = policy?.limits?.events ?? 100_000;
  const { generation, documentId, branch, alias, slot: scope } = row;
  const key = { documentId, branch, alias, scope };
  const source = await db
    .selectFrom("IndexHistoryStream")
    .selectAll()
    .where("generation", "=", previous)
    .where((eb) => eb.and(key))
    .executeTakeFirst();
  const data = source
    ? await db
        .selectFrom("IndexHistoryEvent")
        .select([
          "position",
          "ordinal",
          "occurrence",
          "logicalId",
          "content",
          "disposition",
          "links",
          "projected",
        ])
        .where("stream", "=", source.id)
        .orderBy("position")
        .limit(cap + 1)
        .execute()
    : [];
  const events = data.map((event) => ({
    ...event,
    ordinal: Number(event.ordinal),
  }));
  if (
    source &&
    (events.length > cap ||
      !Number.isSafeInteger(Number(source.through)) ||
      events.length !== source.position + 1 ||
      events.some(
        (event, i) =>
          event.position !== i ||
          !Number.isSafeInteger(event.ordinal) ||
          event.ordinal > Number(source.through),
      ) ||
      !fitsHistoryLimit(events, policy) ||
      indexDigest([source.origin, documentId, branch, alias, scope, events]) !==
        source.receipt)
  )
    return;
  return {
    documents: [documentId],
    origin: source?.origin,
    async publish(trx) {
      const old = await trx
        .selectFrom("IndexHistoryStream")
        .select("id")
        .where("generation", "=", generation)
        .where((eb) => eb.and(key))
        .forUpdate()
        .executeTakeFirst();
      if (old && (await removeStream(trx, old.id))) return false;
      if (!source) return true;
      const { origin, position, through, receipt } = source;
      const target = await trx
        .insertInto("IndexHistoryStream")
        .values({ ...key, generation, origin, position, through, receipt })
        .returning("id")
        .executeTakeFirstOrThrow();
      for (let start = 0; start < events.length; start += 256) {
        await trx
          .insertInto("IndexHistoryEvent")
          .values(
            events
              .slice(start, start + 256)
              .map((event) => ({ ...event, stream: target.id })),
          )
          .execute();
      }
      return true;
    },
  };
}

async function factTransfer(
  db: Kysely<Database>,
  replacement: Replacement,
  row: ExtensionChange,
  policy?: IndexHistoryPolicy,
): Promise<Transfer | undefined> {
  const { plan, previous } = replacement;
  const cap = policy?.limits?.facts ?? 100_000;
  const { generation, branch, alias } = row;
  const source = await db
    .selectFrom("IndexFactCursor")
    .selectAll()
    .where("generation", "=", previous)
    .where("alias", "=", alias)
    .where("branch", "=", branch)
    .executeTakeFirst();
  const records = source
    ? await db
        .selectFrom("IndexFact")
        .select(["documentId", "factId", "sequence", "revision", "fields"])
        .where("cursor", "=", source.id)
        .orderBy("sequence")
        .limit(cap + 1)
        .execute()
    : [];
  let facts = records.map((fact) => ({
    ...fact,
    sequence: Number(fact.sequence),
    revision: Number(fact.revision),
  }));
  if (
    source &&
    (!source.receipt ||
      !source.incarnation ||
      !source.revision ||
      facts.length > cap ||
      !fitsHistoryLimit(facts, policy) ||
      !Number.isSafeInteger(Number(source.through)) ||
      facts.some(
        (fact) =>
          !Number.isSafeInteger(fact.sequence) ||
          !Number.isSafeInteger(fact.revision) ||
          fact.sequence > Number(source.through),
      ))
  )
    return;
  if (source) {
    if (
      !policy ||
      source.tenant !== plan.deployment?.tenant ||
      !(await currentOrigin(db, source.origin, source.tenant))
    )
      return;
    const binding = historySources(plan.handle, policy).find(
      (s) => s.alias === alias,
    )?.binding;
    if (
      binding?.kind !== "external" ||
      binding.adapter !== source.adapter ||
      binding.adapterVersion !== source.version ||
      adapterFor(policy, binding).revision !== source.revision
    )
      return;
    if (
      source.inventory !== inventory(facts) ||
      source.checkpoint !== factCheckpoint(source)
    ) {
      const replayed = await withDeadline(undefined, (signal) =>
        replayFacts(policy, binding, source, signal),
      ).catch(() => undefined);
      if (!replayed) return;
      const purged = await findPurged(db, [
        ...new Set(replayed.map((fact) => fact.documentId)),
      ]);
      facts = replayed.filter((fact) => !purged.has(fact.documentId));
    }
    const docs = [...new Set(facts.map((fact) => fact.documentId))];
    for (let start = 0; start < docs.length; start += 256) {
      const batch = docs.slice(start, start + 256);
      const tracked = await db
        .selectFrom("IndexHistoryCopy")
        .select("documentId")
        .where("documentId", "in", batch)
        .where("tenant", "=", source.tenant)
        .where("adapter", "=", source.adapter)
        .where("version", "=", source.version)
        .where("revision", "=", source.revision)
        .where("incarnation", "=", source.incarnation)
        .execute();
      if (tracked.length !== batch.length) return;
    }
  }
  return {
    documents: [...new Set(facts.map((fact) => fact.documentId))],
    origin: source?.origin,
    async publish(trx) {
      const old = await trx
        .selectFrom("IndexFactCursor")
        .select("id")
        .where("generation", "=", generation)
        .where("alias", "=", alias)
        .where("branch", "=", branch)
        .forUpdate()
        .executeTakeFirst();
      if (old && (await removeCursor(trx, old.id))) return false;
      if (!source) return true;
      const { id: _, ...cursor } = source;
      cursor.inventory = inventory(facts);
      cursor.checkpoint = factCheckpoint(cursor);
      const target = await trx
        .insertInto("IndexFactCursor")
        .values({ ...cursor, generation })
        .returning("id")
        .executeTakeFirstOrThrow();
      for (let start = 0; start < facts.length; start += 256) {
        await trx
          .insertInto("IndexFact")
          .values(
            facts
              .slice(start, start + 256)
              .map((fact) => ({ ...fact, cursor: target.id })),
          )
          .execute();
      }
      return true;
    },
  };
}

async function currentOrigin(
  trx: Kysely<Database>,
  origin: string,
  tenant?: string,
) {
  let identity: unknown;
  try {
    identity = JSON.parse(origin);
  } catch {
    return false;
  }
  if (!Array.isArray(identity) || typeof identity[0] !== "string") return false;
  if (tenant !== undefined && tenant !== identity[0]) return false;
  const current = await trx
    .selectFrom("IndexBarrierOrigin")
    .selectAll()
    .where("tenant", "=", identity[0])
    .forShare()
    .executeTakeFirst();
  return (
    !!current &&
    canonicalIndexJson([
      current.tenant,
      current.store,
      current.incarnation,
      current.logIncarnation,
    ]) === origin
  );
}

async function copyVerified(
  db: Kysely<Database>,
  replacement: Replacement,
  row: ExtensionChange,
  policy?: IndexHistoryPolicy,
): Promise<ExtensionProgress> {
  const { plan, previous } = replacement;
  const dep = plan.handle.dependencies.find(
    (dependency) =>
      dependency.alias === row.alias &&
      dependency.kind === (row.kind === "stream" ? "operations" : "external"),
  );
  const transfer =
    dep &&
    (row.kind === "stream"
      ? await streamTransfer(db, previous, row, policy)
      : await factTransfer(db, replacement, row, policy));
  return db.transaction().execute(async (trx) => {
    const ids = transfer?.documents ?? [];
    if (ids.length) await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(trx, ids);
    if (!(await lockReplacement(trx, replacement))) return "waiting";
    if (
      !transfer ||
      (ids.length && (await findPurged(trx, ids)).size) ||
      (transfer.origin !== undefined &&
        !(await currentOrigin(trx, transfer.origin, plan.deployment?.tenant)))
    ) {
      await postpone(trx, row);
      return "waiting";
    }
    const held = await trx
      .selectFrom("IndexExtensionChange")
      .select("revision")
      .where("revision", "=", row.revision)
      .forUpdate()
      .executeTakeFirst();
    if (!held) return "progress";
    if (!(await transfer.publish(trx))) return "progress";
    await trx
      .deleteFrom("IndexExtensionChange")
      .where((eb) => eb.and(changeKey(row)))
      .execute();
    return "ready";
  });
}

export async function settleHistoryReplacement(
  db: Kysely<Database>,
  plan: InstalledIndex,
  previous: string,
  generation: string,
  policy?: IndexHistoryPolicy,
): Promise<ExtensionProgress> {
  const replacement = { plan, previous, generation };
  const scanned = await scanExtensions(db, replacement, historyDomains);
  if (scanned !== "ready") return scanned;
  const rows = await changes(db, generation, historyDomains).limit(4).execute();
  if (!rows.length) return "ready";
  let advanced = false;
  for (const row of rows) {
    const result = await copyVerified(db, replacement, row, policy);
    if (result !== "waiting") advanced = true;
  }
  return advanced ? "progress" : "waiting";
}

export function canSwapHistoryReplacement(
  trx: Transaction<Database>,
  plan: InstalledIndex,
  previous: string,
  generation: string,
) {
  return readyToSwap(trx, { plan, previous, generation }, historyDomains);
}
