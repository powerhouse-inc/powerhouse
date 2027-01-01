import {
  hasIndexCandidates,
  IndexQueryError,
  type IndexHandle,
} from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import type { InstalledIndex } from "../catalog.js";
import { advanceCandidateFeeds, hasFeeds, hasFeedWork } from "./feeds.js";

const pageSize = 128;
const probeBatch = 16;

export async function hasCandidateWork(
  db: Kysely<Database>,
  handle: IndexHandle,
  generation: string,
): Promise<boolean> {
  if (!hasIndexCandidates(handle)) return false;
  const row = await db
    .selectFrom("IndexCandidateInvalidation")
    .select("probe")
    .where("generation", "=", generation)
    .limit(1)
    .executeTakeFirst();
  return !!row || (hasFeeds(handle) && (await hasFeedWork(db, generation)));
}

interface Probe {
  readonly id: string;
  readonly revision: string;
  readonly purging: boolean;
}

async function expand(
  trx: Transaction<Database>,
  probe: Probe,
): Promise<boolean> {
  const saved = await trx
    .selectFrom("IndexCandidateInvalidation")
    .select(["afterInput", "afterPosition"])
    .where("probe", "=", probe.id)
    .where("revision", probe.purging ? "=" : "<=", probe.revision)
    .orderBy("revision")
    .limit(1)
    .executeTakeFirst();
  const cursor =
    saved ??
    (probe.purging ? { afterInput: "", afterPosition: -1 } : undefined);
  if (!cursor) return false;
  const covered = sql<boolean>`("afterInput","afterPosition") >= (${cursor.afterInput},${cursor.afterPosition})`;
  const start = sql<boolean>`(input,position) > (${cursor.afterInput},${cursor.afterPosition})`;
  const page = await trx
    .selectFrom("IndexCandidateWatch")
    .select(["input", "position"])
    .where("probe", "=", probe.id)
    .where(start)
    .orderBy("input")
    .orderBy("position")
    .limit(pageSize + 1)
    .execute();
  const end = page.at(Math.min(pageSize, page.length) - 1);
  if (end) {
    const pageIds = [
      ...new Set(page.slice(0, pageSize).map((row) => row.input)),
    ];
    const through = sql<boolean>`(input,position) <= (${end.input},${end.position})`;
    if (probe.purging) {
      await trx
        .deleteFrom("IndexCandidateWatch")
        .where("probe", "=", probe.id)
        .where("input", "in", pageIds)
        .where(start)
        .where(through)
        .execute();
    } else {
      const target = await trx
        .selectFrom("IndexCandidateTarget")
        .select("probe")
        .where("probe", "=", probe.id)
        .limit(1)
        .executeTakeFirst();
      await trx
        .updateTable("IndexCandidateWatch")
        .set({ observed: probe.revision, positive: !!target })
        .where("probe", "=", probe.id)
        .where("observed", "<", probe.revision)
        .where("input", "in", pageIds)
        .where(start)
        .where(through)
        .execute();
    }
  }
  if (end && page.length > pageSize) {
    await trx
      .updateTable("IndexCandidateInvalidation")
      .set({ afterInput: end.input, afterPosition: end.position })
      .where("probe", "=", probe.id)
      .where("revision", "<=", probe.revision)
      .where(covered)
      .where(
        sql<boolean>`("afterInput","afterPosition") < (${end.input},${end.position})`,
      )
      .execute();
  } else if (probe.purging) {
    await trx
      .deleteFrom("IndexCandidateProbe")
      .where("id", "=", probe.id)
      .where("purging", "=", true)
      .execute();
  } else {
    await trx
      .deleteFrom("IndexCandidateInvalidation")
      .where("probe", "=", probe.id)
      .where("revision", "<=", probe.revision)
      .where(covered)
      .execute();
  }
  return true;
}

export async function advanceCandidatePurges(
  db: Kysely<Database>,
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    const probes = await trx
      .selectFrom("IndexCandidateProbe")
      .select(["id", "revision", "purging"])
      .where("purging", "=", true)
      .orderBy("id")
      .limit(probeBatch)
      .forUpdate()
      .skipLocked()
      .execute();
    let progressed = false;
    for (const probe of probes) {
      if (await expand(trx, probe)) progressed = true;
    }
    return progressed;
  });
}

export async function advanceIndexCandidates(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generation: string,
  current: () => boolean,
): Promise<boolean> {
  if (!hasIndexCandidates(plan.handle) || !current()) return false;
  const captured = await advanceCandidateFeeds(db, plan, generation, current);
  const outstanding = await db
    .selectFrom("IndexCandidateInvalidation")
    .select("probe")
    .where("generation", "=", generation)
    .orderBy("queuedAt")
    .orderBy("probe")
    .orderBy("revision")
    .limit(probeBatch)
    .execute();
  if (!outstanding.length) return captured;
  return db.transaction().execute(async (trx) => {
    const catalog = await trx
      .selectFrom("IndexCatalog")
      .select("generation")
      .where("generation", "=", generation)
      .where("binding", "=", plan.binding)
      .where("status", "in", ["active", "building"])
      .forShare()
      .executeTakeFirst();
    if (!catalog || !current()) return false;
    const probes = await trx
      .selectFrom("IndexCandidateProbe")
      .select(["id", "revision", "purging"])
      .where(
        "id",
        "in",
        outstanding.map((row) => row.probe),
      )
      .where("generation", "=", generation)
      .orderBy("id")
      .forUpdate()
      .execute();
    let progressed = false;
    for (const probe of probes) {
      if (await expand(trx, probe)) progressed = true;
    }
    if (!current()) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return progressed || captured;
  });
}
