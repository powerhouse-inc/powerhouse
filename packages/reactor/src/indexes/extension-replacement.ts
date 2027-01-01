import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../storage/kysely/document-purges.js";
import type { InstalledIndex } from "./catalog.js";
import type { ExtensionKind, ExtensionChange } from "./providers/schema.js";

export type ExtensionProgress = "ready" | "progress" | "waiting";
export interface Replacement {
  readonly plan: InstalledIndex;
  readonly previous: string;
  readonly generation: string;
}

function matchingOwners(db: Kysely<Database>, plan: InstalledIndex) {
  const owners = db
    .selectFrom("IndexCatalog")
    .where("identity", "=", plan.identity)
    .where("binding", "=", plan.binding)
    .where("digest", "=", plan.handle.planDigest);
  return plan.deployment
    ? owners
        .where("tenant", "=", plan.deployment.tenant)
        .where("incarnation", "=", plan.deployment.incarnation)
    : owners;
}

export function activeExtensionOwner(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generation: string,
) {
  return matchingOwners(db, plan)
    .select("generation")
    .where("generation", "=", generation)
    .where("status", "=", "active");
}

export async function lockReplacement(
  trx: Transaction<Database>,
  { plan, previous, generation }: Replacement,
) {
  const owners = await matchingOwners(trx, plan)
    .select(["generation", "replaces", "status", "tenant", "incarnation"])
    .where("generation", "in", [previous, generation])
    .orderBy("generation")
    .forShare()
    .execute();
  const before = owners.find((r) => r.generation === previous);
  const after = owners.find((r) => r.generation === generation);
  return (
    !plan.blocked &&
    before?.status === "active" &&
    after?.status === "building" &&
    after.replaces === previous &&
    after.tenant === before.tenant &&
    after.incarnation === before.incarnation
  );
}

async function page(
  trx: Kysely<Database>,
  previous: string,
  kind: ExtensionKind,
  after: string,
) {
  switch (kind) {
    case "provider":
      return trx
        .selectFrom("IndexProviderOutbox")
        .select([
          "resource as id",
          "alias",
          "partition as branch",
          "documentId",
          "approval as slot",
        ])
        .where("generation", "=", previous)
        .where("status", "!=", "deleting")
        .where("resource", ">", after)
        .orderBy("resource")
        .limit(64)
        .execute();
    case "stream":
      return trx
        .selectFrom("IndexHistoryStream")
        .select(["id", "alias", "branch", "documentId", "scope as slot"])
        .where("generation", "=", previous)
        .where("id", ">", after)
        .orderBy("id")
        .limit(64)
        .execute();
    case "facts":
      return trx
        .selectFrom("IndexFactCursor")
        .select([
          "id",
          "alias",
          "branch",
          sql<string>`''`.as("documentId"),
          sql<string>`''`.as("slot"),
        ])
        .where("generation", "=", previous)
        .where("id", ">", after)
        .orderBy("id")
        .limit(64)
        .execute();
  }
}

export async function scanExtensions(
  db: Kysely<Database>,
  replacement: Replacement,
  kinds: readonly ExtensionKind[],
): Promise<ExtensionProgress> {
  const { generation, previous } = replacement;
  const scans = await db
    .selectFrom("IndexExtensionScan")
    .select(["kind", "scanAfter"])
    .where("generation", "=", generation)
    .where("previous", "=", previous)
    .where("kind", "in", kinds)
    .orderBy("kind")
    .execute();
  if (scans.length !== kinds.length) return "waiting";
  for (const { kind, scanAfter } of scans) {
    if (scanAfter === "") continue;
    const rows = await page(db, previous, kind, scanAfter ?? "");
    const ids = rows.map((row) => row.documentId).filter(Boolean);
    const status = await db.transaction().execute(async (trx) => {
      if (ids.length) await acquirePurgeLocks(trx, ids, "shared");
      if (!(await lockReplacement(trx, replacement))) return "waiting";
      const cursor = await trx
        .selectFrom("IndexExtensionScan")
        .select("scanAfter")
        .where("generation", "=", generation)
        .where("kind", "=", kind)
        .forUpdate()
        .executeTakeFirst();
      if (cursor?.scanAfter !== scanAfter) return "progress";
      const purged = ids.length
        ? await findPurged(trx, ids)
        : new Set<string>();
      const current = rows.filter((row) => !purged.has(row.documentId));
      if (current.length) {
        await trx
          .insertInto("IndexExtensionChange")
          .values(
            current.map(({ alias, branch, documentId, slot }) => ({
              generation,
              kind,
              alias,
              branch,
              documentId,
              slot,
            })),
          )
          .onConflict((c) =>
            c
              .columns([
                "generation",
                "kind",
                "alias",
                "branch",
                "documentId",
                "slot",
              ])
              .doNothing(),
          )
          .execute();
      }
      await trx
        .updateTable("IndexExtensionScan")
        .set({ scanAfter: rows.length === 64 ? rows[rows.length - 1].id : "" })
        .where("generation", "=", generation)
        .where("kind", "=", kind)
        .execute();
      return rows.length === 64 ? "progress" : "ready";
    });
    if (status !== "ready") return status;
  }
  return "ready";
}

export function changes(
  db: Kysely<Database>,
  generation: string,
  kinds: readonly ExtensionKind[],
) {
  return db
    .selectFrom("IndexExtensionChange")
    .selectAll()
    .where("generation", "=", generation)
    .where("kind", "in", kinds)
    .orderBy("queuedAt")
    .orderBy("revision");
}

export function changeKey({
  generation,
  kind,
  alias,
  branch,
  documentId,
  slot,
}: ExtensionChange) {
  return { generation, kind, alias, branch, documentId, slot };
}

export async function readyToSwap(
  trx: Transaction<Database>,
  replacement: Replacement,
  kinds: readonly ExtensionKind[],
) {
  if (!(await lockReplacement(trx, replacement))) return false;
  const { previous, generation } = replacement;
  const scanned = await trx
    .selectFrom("IndexExtensionScan")
    .select("kind")
    .where("generation", "=", generation)
    .where("previous", "=", previous)
    .where("kind", "in", kinds)
    .where("scanAfter", "=", "")
    .execute();
  if (scanned.length !== kinds.length) return false;
  const debt = await trx
    .selectFrom("IndexExtensionChange")
    .select("generation")
    .where("generation", "=", generation)
    .where("kind", "in", kinds)
    .limit(1)
    .executeTakeFirst();
  return !debt;
}

export async function postpone(
  trx: Transaction<Database>,
  row: ExtensionChange,
) {
  await trx
    .updateTable("IndexExtensionChange")
    .set({ queuedAt: sql<Date>`clock_timestamp()` })
    .where("revision", "=", row.revision)
    .execute();
}

export async function closing(trx: Transaction<Database>, generation: string) {
  const owner = await trx
    .selectFrom("IndexCatalog")
    .select("status")
    .where("generation", "=", generation)
    .forShare()
    .executeTakeFirst();
  return !owner || owner.status === "retired" || owner.status === "suspended";
}

export async function retireChanges(
  trx: Transaction<Database>,
  generation: string,
  kinds: readonly ExtensionKind[],
) {
  const batch = await changes(trx, generation, kinds)
    .limit(128)
    .forUpdate()
    .execute();
  if (batch.length) {
    await trx
      .deleteFrom("IndexExtensionChange")
      .where(
        "revision",
        "in",
        batch.map((c) => c.revision),
      )
      .execute();
    if (batch.length === 128) return true;
  }
  await trx
    .deleteFrom("IndexExtensionScan")
    .where("generation", "=", generation)
    .where("kind", "in", kinds)
    .execute();
  return false;
}
