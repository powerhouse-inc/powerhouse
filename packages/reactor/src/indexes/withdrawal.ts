import { withDeadline } from "./deadline.js";
import { IndexQueryError } from "document-model";
import { sql, type Kysely, type Transaction, type Selectable } from "kysely";
import type { Database } from "../core/types.js";
import { flushIndexStorage } from "./durability.js";
import type {
  IndexHostPolicy,
  InstalledIndex,
  IndexStorageWithdrawal,
} from "./catalog.js";
import type { IndexRetention } from "./retention.js";
import { suspendLockedGeneration } from "./generations.js";

type Withdrawal = Selectable<Database["IndexWithdrawal"]>;

export async function fenceStorage(
  trx: Transaction<Database>,
  plan: Pick<
    InstalledIndex,
    "deployment" | "authority" | "policyRevision" | "binding"
  >,
  journalRequired: boolean,
) {
  const { deployment, authority, policyRevision } = plan;
  if (!deployment || !authority || !policyRevision)
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const prior = await trx
    .selectFrom("IndexWithdrawal")
    .selectAll()
    .where("authority", "=", authority)
    .executeTakeFirst();
  if (prior) return prior;
  const issued = await trx
    .selectFrom("IndexDeployment")
    .select(["binding", "journalRequired"])
    .where("authority", "=", authority)
    .forUpdate()
    .execute();
  const retainEvidence =
    journalRequired || issued.some((copy) => copy.journalRequired);
  const bindings = [
    ...new Set([...issued.map((row) => row.binding), plan.binding]),
  ].sort();
  const copies = await trx
    .selectFrom("IndexCatalog")
    .select("generation")
    .where("binding", "in", bindings)
    .union(
      trx
        .selectFrom("IndexProviderOutbox")
        .select("generation")
        .where("binding", "in", bindings),
    )
    .execute();
  const generations = copies.map((row) => row.generation).sort();
  const withdrawal = await trx
    .insertInto("IndexWithdrawal")
    .values({
      authority,
      tenant: deployment.tenant,
      policyRevision,
      bindings,
      generations,
      journalRequired: retainEvidence,
      recordedAt: retainEvidence ? null : sql<Date>`clock_timestamp()`,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await trx
    .deleteFrom("IndexHostLease")
    .where("binding", "in", bindings)
    .execute();
  await trx
    .updateTable("IndexDeployment")
    .set({ deployed: false, revision: sql<string>`gen_random_uuid()::text` })
    .where("binding", "in", bindings)
    .execute();
  for (const binding of bindings) await suspendLockedGeneration(trx, binding);
  return withdrawal;
}

function evidence(row: Withdrawal): IndexStorageWithdrawal {
  const { authority, tenant, policyRevision, bindings, generations } = row;
  return {
    authority,
    tenant,
    policyRevision,
    bindings: [...bindings],
    generations: [...generations],
  };
}

export async function recordStorageWithdrawal(
  db: Kysely<Database>,
  policy: IndexHostPolicy,
  row: Withdrawal,
  signal: AbortSignal,
) {
  if (row.recordedAt !== null) return;
  const journal = policy.storageJournal;
  if (!journal) throw new IndexQueryError("INDEX_UNAVAILABLE");
  await withDeadline(
    { signal, options: { timeoutMs: journal.timeoutMs } },
    (step) => journal.record(evidence(row), step),
  );
  await db
    .updateTable("IndexWithdrawal")
    .set({ recordedAt: sql<Date>`clock_timestamp()` })
    .where("authority", "=", row.authority)
    .where("recordedAt", "is", null)
    .execute();
}

export async function drainStorageWithdrawals(
  db: Kysely<Database>,
  policy: IndexHostPolicy,
  signal: AbortSignal,
  retention: IndexRetention,
) {
  const rows = await db
    .selectFrom("IndexWithdrawal")
    .selectAll()
    .where("tenant", "=", policy.tenant)
    .where("completedAt", "is", null)
    .orderBy(sql`"attemptedAt" asc nulls first`)
    .limit(16)
    .execute();
  let outstanding = false;
  for (const row of rows) {
    signal.throwIfAborted();
    const mark = db
      .updateTable("IndexWithdrawal")
      .where("authority", "=", row.authority)
      .where("completedAt", "is", null);
    await mark.set({ attemptedAt: sql<Date>`clock_timestamp()` }).execute();
    try {
      const released = await retention.release({
        kind: "storage",
        id: row.authority,
        bindings: row.bindings,
        tenant: policy.tenant,
      });
      await recordStorageWithdrawal(db, policy, row, signal);
      const pending = await db
        .selectFrom("IndexCatalog")
        .select("generation")
        .where("binding", "in", row.bindings)
        .unionAll(
          db
            .selectFrom("IndexProviderOutbox")
            .select("generation")
            .where("binding", "in", row.bindings),
        )
        .limit(1)
        .executeTakeFirst();
      if (pending || !released) {
        outstanding = true;
        continue;
      }
      if (row.journalRequired) {
        const journal = policy.storageJournal;
        if (!journal) {
          outstanding = true;
          continue;
        }
        await flushIndexStorage(db);
        await withDeadline(
          { signal, options: { timeoutMs: journal.timeoutMs } },
          (step) => journal.confirm(evidence(row), step),
        );
      }
      await mark.set({ completedAt: sql<Date>`clock_timestamp()` }).execute();
    } catch {
      outstanding = true;
    }
  }
  return outstanding || rows.length === 16;
}
