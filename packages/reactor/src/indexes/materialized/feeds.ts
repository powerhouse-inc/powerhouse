import { yieldWhenDue } from "../../shared/utils.js";
import { settleClaims } from "../queue.js";
import { lockIndexSources } from "../writer.js";
import {
  hasIndexCandidates,
  indexDigest,
  IndexQueryError,
  type IndexHandle,
} from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../../storage/kysely/document-purges.js";
import type { InstalledIndex } from "../catalog.js";
import { prepareIndexCandidates } from "./prepare.js";
import { projectFeed } from "./project-feed.js";
import { publishIndexCandidates } from "./publish.js";

export function hasFeeds(handle: IndexHandle) {
  return handle.dependencies.some(
    (dependency) =>
      dependency.kind === "operations" ||
      dependency.kind === "external" ||
      dependency.kind === "drive-folder",
  );
}

export async function pendingCandidateScan(
  db: Kysely<Database>,
  generation: string,
) {
  return db
    .selectFrom("IndexCandidateRoute")
    .select(["alias", "scanAfter"])
    .where("generation", "=", generation)
    .where("kind", "=", "drive-folder")
    .where((eb) =>
      eb.or([eb("scanAfter", "is", null), eb("scanAfter", "!=", "")]),
    )
    .orderBy("alias")
    .limit(1)
    .executeTakeFirst();
}

export async function hasFeedWork(
  db: Kysely<Database>,
  generation: string,
): Promise<boolean> {
  const pending = await db
    .selectFrom("IndexCandidateInput")
    .select("id")
    .where("generation", "=", generation)
    .where("pending", "=", true)
    .limit(1)
    .executeTakeFirst();
  return !!pending || !!(await pendingCandidateScan(db, generation));
}

async function own(
  trx: Transaction<Database>,
  plan: InstalledIndex,
  generation: string,
) {
  return trx
    .selectFrom("IndexCatalog")
    .select("generation")
    .where("generation", "=", generation)
    .where("binding", "=", plan.binding)
    .where("status", "in", ["active", "building"])
    .forShare()
    .executeTakeFirst();
}

async function scan(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generation: string,
  current: () => boolean,
): Promise<boolean> {
  const route = await pendingCandidateScan(db, generation);
  if (!route) return false;
  const { alias, scanAfter } = route;
  const page = await db
    .selectFrom("DocumentSnapshot")
    .select(["id", "documentId", "branch"])
    .where("scope", "=", "header")
    .where("documentType", "in", [
      "powerhouse/document-drive",
      "powerhouse/reactor-drive",
    ])
    .$if(scanAfter !== null, (q) => q.where("id", ">", scanAfter!))
    .orderBy("id")
    .limit(128)
    .execute();
  return db.transaction().execute(async (trx) => {
    const ids = page.map((item) => item.documentId);
    await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(trx, ids);
    const purged = await findPurged(trx, ids);
    if (!(await own(trx, plan, generation)) || !current()) return false;
    const latest = await trx
      .selectFrom("IndexCandidateRoute")
      .select("scanAfter")
      .where("generation", "=", generation)
      .where("alias", "=", alias)
      .forUpdate()
      .executeTakeFirst();
    if (latest?.scanAfter !== scanAfter) return false;
    const rows = page
      .filter((row) => !purged.has(row.documentId))
      .map(({ documentId, branch }) => ({
        generation,
        alias,
        documentId,
        branch,
        kind: "drive-folder" as const,
      }));
    if (rows.length)
      await trx
        .insertInto("IndexCandidateInput")
        .values(rows)
        .onConflict((oc) =>
          oc
            .columns(["generation", "alias", "documentId", "branch"])
            .doUpdateSet({
              pending: true,
              turn: sql<string>`excluded.turn`,
              revision: sql<string>`gen_random_uuid()::text`,
              queuedAt: sql<Date>`clock_timestamp()`,
            })
            .where("IndexCandidateInput.pending", "=", false),
        )
        .execute();
    await trx
      .updateTable("IndexCandidateRoute")
      .set({ scanAfter: page.at(-1)?.id ?? "" })
      .where("generation", "=", generation)
      .where("alias", "=", alias)
      .execute();
    if (!current()) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return true;
  });
}

export function feedLimits(plan: InstalledIndex) {
  const { limits } = plan.projection;
  return {
    cap: Math.min(limits?.rows ?? 10000, limits?.items ?? 10000),
    bytes: limits?.bytes ?? 1048576,
  };
}

export async function advanceCandidateFeeds(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generation: string,
  current: () => boolean,
  checkpoint = yieldWhenDue(),
): Promise<boolean> {
  const { handle } = plan;
  if (!hasIndexCandidates(handle) || !hasFeeds(handle)) return false;
  const scanning = await scan(db, plan, generation, current);
  const batch = await db
    .selectFrom("IndexCandidateInput")
    .selectAll()
    .where("generation", "=", generation)
    .where("pending", "=", true)
    .orderBy("turn")
    .orderBy("id")
    .limit(16)
    .forUpdate()
    .skipLocked()
    .execute();
  if (!batch.length) return scanning;
  const { cap, bytes } = feedLimits(plan);
  const results = new Map<string, Awaited<ReturnType<typeof projectFeed>>>();
  const revisions = new Map<string, string>();
  for (const input of batch) {
    await checkpoint();
    if (!current()) return false;
    const result = await projectFeed(db, handle, input, cap, bytes);
    const receipt = indexDigest([input.kind, result]);
    revisions.set(input.id, receipt);
    if (input.kind === "drive-folder" || input.receipt !== receipt)
      results.set(input.id, result);
  }
  const edits = batch
    .filter((input) => results.has(input.id))
    .map((input) => ({ ...input, revision: revisions.get(input.id)! }));
  const prepared = await prepareIndexCandidates(handle, edits, results, db);
  return db.transaction().execute(async (trx) => {
    const ids = [...batch.map((row) => row.documentId), ...prepared.targetIds];
    await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(
      trx,
      batch.map((row) => row.documentId),
    );
    const purged = await findPurged(trx, ids);
    if (!(await own(trx, plan, generation)) || !current()) return false;
    const locked = await trx
      .selectFrom("IndexCandidateInput")
      .select(["id", "revision", "turn"])
      .where(
        "id",
        "in",
        batch.map((row) => row.id),
      )
      .where("pending", "=", true)
      // Writers capture every alias together. Skip rows claimed since selection
      // so the worker never waits on a writer while holding another alias.
      .orderBy("alias")
      .orderBy("documentId")
      .orderBy("branch")
      .forUpdate()
      .skipLocked()
      .execute();
    if (!locked.length) return scanning;
    const { accepted: available } = await settleClaims(
      trx,
      "IndexCandidateInput",
      batch,
      locked,
    );
    const accepted = new Set<string>();
    for (const row of available) {
      if (purged.has(row.documentId)) {
        await trx
          .deleteFrom("IndexCandidateInput")
          .where("id", "=", row.id)
          .execute();
        continue;
      }
      accepted.add(row.id);
    }
    await publishIndexCandidates(
      trx,
      generation,
      prepared,
      edits.filter((row) => accepted.has(row.id)),
      purged,
    );
    if (accepted.size) {
      const values = [...accepted].map(
        (id) => sql`when ${id} then ${revisions.get(id)!}`,
      );
      await trx
        .updateTable("IndexCandidateInput")
        .set({
          pending: false,
          queuedAt: sql<Date>`clock_timestamp()`,
          receipt: sql<string>`case id ${sql.join(values, sql` `)} end`,
        })
        .where("id", "in", [...accepted])
        .execute();
    }
    if (!current()) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return true;
  });
}
