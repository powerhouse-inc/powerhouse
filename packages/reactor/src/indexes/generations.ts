import { canSwapProviderReplacement } from "./providers/index.js";
import { canSwapHistoryReplacement } from "./history/index.js";
import { hasCandidateWork } from "./materialized/index.js";
import { canonicalIndexJson, hasIndexCandidates } from "document-model";
import { IndexQueryError, type IndexDependency } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import { v4 as uuid } from "uuid";
import type { Database } from "../core/types.js";
import { indexSchema } from "../storage/migrations/index-schema.js";
import type { InstalledIndex } from "./catalog.js";

function capturePaths(dependency: IndexDependency) {
  const byScope = new Map<string, string[][]>([
    ["header", []],
    ["document", [["version"], ["isDeleted"]]],
  ]);
  for (const path of dependency.paths) {
    const scope = path[0] === "state" ? path[1] : path[0];
    const keys = path.slice(path[0] === "state" ? 2 : 1);
    if (!byScope.has(scope)) byScope.set(scope, []);
    byScope.get(scope)!.push(keys);
  }
  return JSON.stringify(Object.fromEntries(byScope));
}

export async function installGeneration(
  db: Kysely<Database>,
  plan: InstalledIndex,
  replace?: string,
) {
  return db.transaction().execute(async (trx) => {
    await lockIndexRoutes(trx);
    return installLockedGeneration(trx, plan, replace);
  });
}

export async function lockIndexRoutes(trx: Transaction<Database>) {
  const schema = indexSchema(trx);
  await sql`lock table ${schema}."DocumentSnapshot" in share mode`.execute(trx);
  await sql`lock table ${schema}."IndexCatalog" in exclusive mode`.execute(trx);
}

export async function installLockedGeneration(
  trx: Transaction<Database>,
  plan: InstalledIndex,
  replace?: string,
) {
  const current = await trx
    .selectFrom("IndexCatalog")
    .selectAll()
    .where("binding", "=", plan.binding)
    .where("status", "in", ["active", "building"])
    .orderBy("generation")
    .forUpdate()
    .execute();
  const active = current.find((g) => g.status === "active");
  if (replace && active?.generation !== replace)
    throw new IndexQueryError("INDEX_PLAN_MISMATCH");
  const prior =
    current.find((g) => g.status === "building") ??
    (!replace ? active : undefined);
  if (prior) return prior;
  const generation = uuid();
  const row = await trx
    .insertInto("IndexCatalog")
    .values({
      generation,
      identity: plan.identity,
      digest: plan.handle.planDigest,
      binding: plan.binding,
      status: "building",
      scanAfter: null,
      plan: canonicalIndexJson(plan.handle),
      replaces: active?.generation ?? null,
      ...plan.deployment,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  const routes = plan.handle.dependencies
    .filter(
      (d) =>
        d.kind !== "drive-folder" &&
        d.kind !== "operations" &&
        d.kind !== "external",
    )
    .map((d) => ({
      generation,
      alias: d.alias,
      documentType: d.documentType,
      version: d.version,
      paths: capturePaths(d),
    }));
  if (routes.length)
    await trx.insertInto("IndexRoute").values(routes).execute();
  return row;
}

export async function suspendLockedGeneration(
  trx: Transaction<Database>,
  binding: string,
) {
  const affected = await trx
    .updateTable("IndexCatalog")
    .set({ status: "suspended" })
    .where("binding", "=", binding)
    .where("status", "in", ["active", "building"])
    .returning("generation")
    .execute();
  if (!affected.length) return;
  const generations = affected.map((g) => g.generation);
  await trx
    .deleteFrom("IndexRoute")
    .where("generation", "in", generations)
    .execute();
}

export { scanBatch } from "./inventory.js";

async function retire(trx: Transaction<Database>, generation: string) {
  await trx
    .updateTable("IndexCatalog")
    .set({ status: "retired" })
    .where("generation", "=", generation)
    .execute();
  await trx
    .deleteFrom("IndexRoute")
    .where("generation", "=", generation)
    .execute();
}

const maxFinalCaptures = 16;

async function pairedCaptures(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generation: string,
  previous: string,
) {
  const queue = db
    .selectFrom("IndexComparison as q")
    .selectAll()
    .where("q.generation", "=", generation)
    .limit(maxFinalCaptures + 1)
    .as("queue");
  const items = await db
    .selectFrom(queue)
    .leftJoin("IndexInput as a", (join) =>
      join
        .on("a.generation", "=", previous)
        .onRef("a.alias", "=", "queue.alias")
        .onRef("a.documentId", "=", "queue.documentId")
        .onRef("a.branch", "=", "queue.branch"),
    )
    .leftJoin("IndexInput as b", (join) =>
      join
        .onRef("b.generation", "=", "queue.generation")
        .onRef("b.alias", "=", "queue.alias")
        .onRef("b.documentId", "=", "queue.documentId")
        .onRef("b.branch", "=", "queue.branch"),
    )
    .select([
      "queue.revision",
      "queue.status",
      "a.outcome as old",
      "b.outcome as next",
      "a.lastCapture as prior",
      "b.lastCapture as current",
    ])
    .execute();
  if (items.length === 0) return [];
  if (
    items.length > maxFinalCaptures ||
    hasIndexCandidates(plan.handle) ||
    plan.handle.kind !== "ordered"
  )
    return;
  if (
    items.every(
      (item) =>
        item.status === "pending" &&
        item.old === "pending" &&
        item.next === "pending" &&
        item.prior !== null &&
        item.prior === item.current,
    )
  )
    return items.map((item) => item.revision);
}

export async function canCloseComparison(
  db: Kysely<Database>,
  plan: InstalledIndex,
  row: {
    generation: string;
    replaces: string | null;
    predecessorAfter: string | null;
    feedsAfter: string | null;
  },
) {
  if (!row.replaces || row.predecessorAfter !== "" || row.feedsAfter !== "")
    return false;
  return !!(await pairedCaptures(db, plan, row.generation, row.replaces));
}

export async function activate(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generation: string,
  authorized = () => true,
) {
  return db.transaction().execute(async (trx) => {
    await lockIndexRoutes(trx);
    const current = await trx
      .selectFrom("IndexCatalog")
      .selectAll()
      .where("binding", "=", plan.binding)
      .where("status", "in", ["active", "building"])
      .orderBy("generation")
      .forUpdate()
      .execute();
    const next = current.find(
      (g) => g.generation === generation && g.status === "building",
    );
    if (
      !next ||
      next.scanAfter !== "" ||
      next.creationAfter !== -1 ||
      !authorized()
    )
      return false;
    const previous = current.find((g) => g.status === "active");
    if (next.replaces !== (previous?.generation ?? null)) return false;
    if (previous) {
      if (next.predecessorAfter !== "" || next.feedsAfter !== "") return false;
      const tail = await pairedCaptures(
        trx,
        plan,
        generation,
        previous.generation,
      );
      if (!tail || (await hasCandidateWork(trx, plan.handle, generation)))
        return false;
      if (
        !(await canSwapProviderReplacement(
          trx,
          plan,
          previous.generation,
          generation,
        )) ||
        !(await canSwapHistoryReplacement(
          trx,
          plan,
          previous.generation,
          generation,
        ))
      )
        return false;
      if (tail.length)
        await trx
          .deleteFrom("IndexComparison")
          .where("generation", "=", generation)
          .where("revision", "in", tail)
          .execute();
      await retire(trx, previous.generation);
      await trx
        .deleteFrom("IndexExtensionScan")
        .where("generation", "=", generation)
        .execute();
    }
    await trx
      .updateTable("IndexCatalog")
      .set({ status: "active", replaces: null })
      .where("generation", "=", generation)
      .execute();
    await trx
      .updateTable("IndexAction")
      .set({ outcome: "completed" })
      .where("generation", "=", generation)
      .where("action", "=", "rebuild")
      .where("outcome", "in", ["accepted", "running"])
      .execute();
    if (!authorized()) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return true;
  });
}
