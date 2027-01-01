import { lockIndexSources } from "./writer.js";
import { sql, type Kysely } from "kysely";
import type { Database } from "../core/types.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../storage/kysely/document-purges.js";
import type { InstalledIndex } from "./catalog.js";
import { matchesReceipt } from "./comparison.js";
import { evaluateInput, requiredScopes } from "./projection.js";
import type { IndexGeneration, IndexInput } from "./schema.js";

const pageSize = 128;

async function headers(
  db: Kysely<Database>,
  types: string[],
  after: string | null,
) {
  if (!types.length) return [];
  return db
    .selectFrom("DocumentSnapshot")
    .select(["id", "documentId", "branch", "documentType"])
    .where("documentType", "in", types)
    .where("scope", "=", "header")
    .where("id", ">", after ?? "")
    .orderBy("id")
    .limit(pageSize)
    .execute();
}

async function creationBoundary(db: Kysely<Database>) {
  const last = await db
    .selectFrom("operation_index_operations")
    .select("ordinal")
    .orderBy("ordinal", "desc")
    .limit(1)
    .executeTakeFirst();
  return last?.ordinal ?? 0;
}

async function creations(
  db: Kysely<Database>,
  types: string[],
  after: number,
  through: number,
) {
  if (!types.length) return [];
  return db
    .selectFrom("operation_index_operations as op")
    .select([
      "op.ordinal as id",
      "op.documentId",
      "op.branch",
      "op.documentType",
    ])
    .where("op.documentType", "in", types)
    .where("op.ordinal", ">", after)
    .where("op.ordinal", "<=", through)
    .where(
      sql<boolean>`op.scope='document' and op.action->>'type'='CREATE_DOCUMENT'`,
    )
    .where("op.deniedReason", "is", null)
    .orderBy("op.ordinal")
    .limit(pageSize)
    .execute();
}

export async function scanBatch(
  db: Kysely<Database>,
  plan: InstalledIndex,
  catalog: IndexGeneration,
) {
  const { generation, status } = catalog;
  const initial = status === "building";
  const after = initial ? catalog.scanAfter : catalog.sourceAfter;
  const creation = initial ? catalog.creationAfter : catalog.inspectAfter;
  if (after === "" && (initial ? creation === -1 : creation === ""))
    return false;
  const deps = plan.handle.dependencies.filter(
    (d) => d.kind === undefined || d.kind === "document",
  );
  const types = [...new Set(deps.map((d) => d.documentType))];
  const through =
    after === "" && types.length
      ? (catalog.creationThrough ?? (await creationBoundary(db)))
      : null;
  const page =
    through === null
      ? await headers(db, types, after)
      : await creations(db, types, Number(creation ?? 0), through);
  const next = page.length === pageSize ? String(page.at(-1)!.id) : "";
  await db.transaction().execute(async (trx) => {
    const ids = page.map((row) => row.documentId);
    await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(trx, ids);
    const purged = await findPurged(trx, ids);
    const latest = await trx
      .selectFrom("IndexCatalog")
      .selectAll()
      .where("generation", "=", generation)
      .forUpdate()
      .executeTakeFirst();
    if (
      latest?.status !== status ||
      (initial ? latest.scanAfter : latest.sourceAfter) !== after ||
      (initial ? latest.creationAfter : latest.inspectAfter) !== creation
    )
      return;
    const inputs = page
      .filter((row) => !purged.has(row.documentId))
      .flatMap((row) =>
        deps
          .filter((d) => d.documentType === row.documentType)
          .map((d) => ({
            generation,
            alias: d.alias,
            documentId: row.documentId,
            branch: row.branch,
          })),
      );
    for (let offset = 0; offset < inputs.length; offset += 512) {
      await trx
        .insertInto("IndexInput")
        .values(inputs.slice(offset, offset + 512))
        .onConflict((oc) =>
          oc
            .columns(["generation", "alias", "documentId", "branch"])
            .doNothing(),
        )
        .execute();
    }
    const cursor =
      after === ""
        ? initial
          ? { creationAfter: next ? Number(next) : -1 }
          : { inspectAfter: next }
        : initial
          ? { scanAfter: next }
          : { sourceAfter: next };
    await trx
      .updateTable("IndexCatalog")
      .set({ ...cursor, creationThrough: next ? through : null })
      .where("generation", "=", generation)
      .execute();
  });
  return true;
}

async function verifyPage(
  db: Kysely<Database>,
  plan: InstalledIndex,
  inputs: IndexInput[],
  current: () => boolean,
) {
  const scopes = [
    ...new Set([
      "header",
      "document",
      ...plan.handle.dependencies.flatMap(requiredScopes),
    ]),
  ];
  const repair: IndexInput[] = [];
  if (!inputs.length) return repair;
  const rows = await db
    .selectFrom("DocumentSnapshot")
    .select([
      "scope",
      "documentType",
      "branch",
      "documentId",
      "content",
      "metadata",
      "isDeleted",
    ])
    .where(
      "documentId",
      "in",
      inputs.map((i) => i.documentId),
    )
    .where(
      "branch",
      "in",
      inputs.map((i) => i.branch),
    )
    .where("scope", "in", scopes)
    .execute();
  for (const input of inputs) {
    if (!current()) break;
    const source = rows.filter(
      (r) => r.documentId === input.documentId && r.branch === input.branch,
    );
    const receipt = await evaluateInput(plan, input, source);
    const entries = await db
      .selectFrom("IndexEntry")
      .select(["generation", "branch", "entry", "sortKey"])
      .where("input", "=", input.id)
      .orderBy("position")
      .execute();
    if (!matchesReceipt(input, entries, receipt)) repair.push(input);
  }
  return repair;
}

export async function inspectGeneration(
  db: Kysely<Database>,
  plan: InstalledIndex,
  row: IndexGeneration,
  current: () => boolean,
) {
  if (row.status !== "active" || new Date(row.inspectAt).getTime() > Date.now())
    return false;
  if (await scanBatch(db, plan, row)) return true;
  const inputs = await db
    .selectFrom("IndexInput")
    .selectAll()
    .where("generation", "=", row.generation)
    .where("outcome", "!=", "pending")
    .where("id", ">", row.inputAfter ?? "")
    .orderBy("id")
    .limit(32)
    .execute();
  const repair = await verifyPage(db, plan, inputs, current);
  const more = inputs.length === 32;
  if (!current()) return false;
  await db.transaction().execute(async (trx) => {
    const ids = repair.map((r) => r.documentId);
    await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(trx, ids);
    const purged = await findPurged(trx, ids);
    const existing = await trx
      .selectFrom("IndexCatalog")
      .selectAll()
      .where("generation", "=", row.generation)
      .where("status", "=", "active")
      .forUpdate()
      .executeTakeFirst();
    if (
      !existing ||
      existing.inputAfter !== row.inputAfter ||
      existing.inspectAfter !== "" ||
      !current()
    )
      return;
    for (const input of repair) {
      if (purged.has(input.documentId)) continue;
      await trx
        .updateTable("IndexInput")
        .set({
          outcome: "pending",
          revision: sql<string>`gen_random_uuid()::text`,
          workRef: sql<string>`gen_random_uuid()::text`,
          turn: sql<string>`default`,
          queuedAt: sql<Date>`clock_timestamp()`,
          failure: null,
        })
        .where("id", "=", input.id)
        .where("revision", "=", input.revision)
        .execute();
    }
    await trx
      .updateTable("IndexCatalog")
      .set(
        more
          ? { inputAfter: inputs.at(-1)!.id }
          : {
              inputAfter: null,
              sourceAfter: null,
              inspectAfter: null,
              inspectAt: sql<Date>`clock_timestamp()+interval '1 hour'`,
            },
      )
      .where("generation", "=", row.generation)
      .execute();
  });
  return more || repair.length > 0;
}
