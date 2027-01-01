import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import type { InstalledIndex } from "../catalog.js";
import {
  changes,
  closing,
  lockReplacement,
  postpone,
  readyToSwap,
  retireChanges,
  scanExtensions,
  type ExtensionProgress,
  type Replacement,
} from "../extension-replacement.js";
import type { IndexProviderHost } from "./host.js";
import { withdraw } from "./outbox.js";
import type { ExtensionChange } from "./schema.js";

const domains = ["provider"] as const;

async function covered(
  db: Kysely<Database>,
  replacement: Replacement,
  change: ExtensionChange,
  host?: IndexProviderHost,
) {
  const { previous, generation } = replacement;
  const { alias, branch, documentId, slot } = change;
  const resources = await db
    .selectFrom("IndexProviderOutbox")
    .selectAll()
    .where("generation", "in", [previous, generation])
    .where("status", "!=", "deleting")
    .where("alias", "=", alias)
    .where("documentId", "=", documentId)
    .where("partition", "=", branch)
    .where("approval", "=", slot)
    .limit(3)
    .execute();
  if (!resources.length) return true;
  const prior = resources.find((r) => r.generation === previous);
  const next = resources.find((r) => r.generation === generation);
  if (!host || resources.length !== Number(!!prior) + Number(!!next))
    return false;
  return host.coversReplacement(prior, next);
}

export async function settleProviderReplacement(
  db: Kysely<Database>,
  plan: InstalledIndex,
  previous: string,
  generation: string,
  host?: IndexProviderHost,
): Promise<ExtensionProgress> {
  const replacement = { plan, previous, generation };
  const scanned = await scanExtensions(db, replacement, domains);
  if (scanned !== "ready") return scanned;
  const batch = await changes(db, generation, domains).limit(16).execute();
  if (!batch.length) return "ready";
  let advanced = false;
  for (const row of batch) {
    const ready = await covered(db, replacement, row, host);
    const cleared = await db.transaction().execute(async (trx) => {
      if (!(await lockReplacement(trx, replacement))) return false;
      if (!ready) {
        await postpone(trx, row);
        return false;
      }
      const deleted = await trx
        .deleteFrom("IndexExtensionChange")
        .where("revision", "=", row.revision)
        .executeTakeFirst();
      return Number(deleted.numDeletedRows) === 1;
    });
    if (cleared) advanced = true;
  }
  if (!(await changes(db, generation, domains).limit(1).executeTakeFirst()))
    return "ready";
  return advanced ? "progress" : "waiting";
}

export function canSwapProviderReplacement(
  trx: Transaction<Database>,
  plan: InstalledIndex,
  previous: string,
  generation: string,
) {
  return readyToSwap(trx, { plan, previous, generation }, domains);
}

/** Queue deletes in small pages. Outbox and inventory keep remote erasure durable after catalog removal. */
export function advanceProviderRetirement(
  db: Kysely<Database>,
  generation: string,
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    if (!(await closing(trx, generation))) return false;
    const page = await trx
      .selectFrom("IndexProviderOutbox")
      .select("resource")
      .where("generation", "=", generation)
      .where("status", "!=", "deleting")
      .orderBy("resource")
      .limit(128)
      .forUpdate()
      .execute();
    if (page.length) {
      await withdraw(trx)
        .where(
          "resource",
          "in",
          page.map((row) => row.resource),
        )
        .execute();
      if (page.length === 128) return true;
    }
    return retireChanges(trx, generation, domains);
  });
}
