import {
  canonicalIndexJson,
  defineIndex,
  evaluatePackageIndex,
  indexDigest,
  projectIndexSource,
  type IndexContribution,
  type IndexHandle,
} from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../../src/core/types.js";
import type { InstalledIndex } from "../../../src/indexes/catalog.js";
import {
  advanceIndexCandidates,
  prepareIndexCandidates,
  publishIndexCandidates,
  readIndexCandidates,
} from "../../../src/indexes/materialized/index.js";
import type { IndexInput } from "../../../src/indexes/schema.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../../../src/storage/kysely/document-purges.js";
import { Assignment } from "../fixture.js";

export const direct = defineIndex({
  name: "byTarget",
  sources: { r: Assignment, t: Assignment },
  execution: "materialized",
  query: ({ db }) =>
    db
      .selectFrom("r")
      .leftJoin("t", "r.label", "t.$id")
      .where("r.priority", "=", 1)
      .select(["r.label", "t.priority as matched"]),
  key: ["label"],
});
export const alternate = defineIndex({
  name: "byCode",
  sources: { r: Assignment, t: Assignment },
  execution: "materialized",
  query: ({ db }) =>
    db
      .selectFrom("r")
      .leftJoin("t", "r.label", "t.label")
      .select(["r.label", "t.priority as matched"]),
  key: ["label"],
});
export type Source = {
  alias: "r" | "t";
  documentId: string;
  branch?: string;
  label?: string;
  priority?: number;
  outcome?: "failed" | "unknown" | "empty";
};

export function root(
  documentId: string,
  label: string,
  branch = "main",
): Source {
  return { alias: "r", documentId, label, priority: 1, branch };
}

export function target(
  documentId: string,
  label: string,
  priority = 2,
  branch = "main",
): Source {
  return { alias: "t", documentId, label, priority, branch };
}

interface Receipt {
  readonly outcome: "published" | "empty" | "failed" | "unknown";
  readonly entries: readonly { entry: string }[];
}

async function project(handle: IndexHandle, source: Source): Promise<Receipt> {
  if (source.outcome) return { outcome: source.outcome, entries: [] };
  const contributions = await projectIndexSource(handle, source.alias, {
    header: {
      id: source.documentId,
      branch: source.branch ?? "main",
      documentType: "test/assignment",
    },
    state: {
      document: { version: 1 },
      global: { label: source.label, priority: source.priority, notes: null },
    },
  });
  return {
    outcome: "published",
    entries: contributions.map((row) => ({ entry: canonicalIndexJson(row) })),
  };
}

export async function install(
  db: Kysely<Database>,
  handle: IndexHandle,
  generation = "g1",
) {
  const plan: InstalledIndex = {
    id: ["fixture", handle.name],
    handle,
    identity: handle.name,
    binding: indexDigest([generation, handle.planDigest]),
    projection: {},
  };
  await db
    .insertInto("IndexCatalog")
    .values({
      generation,
      identity: plan.identity,
      binding: plan.binding,
      digest: handle.planDigest,
      plan: canonicalIndexJson(handle),
      scanAfter: "",
      status: "active",
    })
    .execute();

  async function stage(sources: Source[]) {
    const states = await Promise.all(
      sources.map((source) => project(handle, source)),
    );
    const rows = sources.map(({ alias, documentId, branch }) => ({
      generation,
      alias,
      documentId,
      branch: branch ?? "main",
    }));
    const batch: IndexInput[] = [];
    for (let offset = 0; offset < rows.length; offset += 500) {
      const items = await db
        .insertInto("IndexInput")
        .values(rows.slice(offset, offset + 500))
        .onConflict((oc) =>
          oc
            .columns(["generation", "alias", "documentId", "branch"])
            .doUpdateSet({
              revision: sql<string>`gen_random_uuid()::text`,
              queuedAt: sql<Date>`clock_timestamp()`,
              outcome: "pending",
            }),
        )
        .returningAll()
        .execute();
      batch.push(...items);
    }
    const results = new Map(
      batch.map((item, index) => [item.id, states[index]]),
    );
    const prepared = await prepareIndexCandidates(handle, batch, results, db);
    return async (hold?: (trx: Transaction<Database>) => Promise<void>) =>
      db.transaction().execute(async (trx) => {
        const ids = [
          ...batch.map((item) => item.documentId),
          ...prepared.targetIds,
        ];
        await acquirePurgeLocks(trx, ids, "shared");
        const purged = await findPurged(trx, ids);
        const locked = await trx
          .selectFrom("IndexInput")
          .select(["id", "revision", "outcome"])
          .where(
            "id",
            "in",
            batch.map((input) => input.id),
          )
          .orderBy("id")
          .forUpdate()
          .execute();
        const pending = new Map(
          locked
            .filter((row) => row.outcome === "pending")
            .map((row) => [row.id, row.revision]),
        );
        const accepted = batch.filter(
          (row) => pending.get(row.id) === row.revision,
        );
        for (const outcome of [
          "published",
          "failed",
          "unknown",
          "empty",
        ] as const) {
          const group = accepted
            .filter((row) => results.get(row.id)?.outcome === outcome)
            .map((row) => row.id);
          if (group.length)
            await trx
              .updateTable("IndexInput")
              .set({ outcome })
              .where("id", "in", group)
              .execute();
        }
        await publishIndexCandidates(
          trx,
          generation,
          prepared,
          accepted,
          purged,
        );
        await hold?.(trx);
      });
  }

  async function publish(...sources: Source[]) {
    const commit = await stage(sources);
    await commit();
  }
  async function query(sources: Source[], branch = "main") {
    const rows: Record<string, IndexContribution[]> = { r: [], t: [] };
    for (const source of sources) {
      const receipt = await project(handle, source);
      for (const row of receipt.entries)
        rows[source.alias].push(JSON.parse(row.entry) as IndexContribution);
    }
    const candidates = await readIndexCandidates(
      db,
      handle,
      generation,
      branch,
      rows,
    );
    return evaluatePackageIndex(handle, rows, { branch }, candidates).map(
      (hit) => [hit.documentId, hit.value?.matched],
    );
  }
  const tick = (current = () => true) =>
    advanceIndexCandidates(db, plan, generation, current);
  async function drain() {
    let pages = 0;
    while (await tick()) {
      if (++pages > 1024) throw new Error("Candidate queue failed to settle");
    }
    return pages;
  }
  return { plan, stage, publish, query, tick, drain };
}
