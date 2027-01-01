import { IndexQueryError } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import { flushIndexStorage } from "./durability.js";
import type { IndexHostPolicy } from "./catalog.js";
import type { Database as StorageDatabase } from "../storage/kysely/types.js";
import type { IndexDatabase } from "./schema.js";

type IntentTables = Pick<
  IndexDatabase,
  "IndexExportStore" | "IndexErasureIntent" | "IndexErasureReceipt"
>;
const handlers = new WeakMap<object, () => void>();

export async function enrollErasureJournals(
  db: Kysely<Database>,
  policy: IndexHostPolicy,
) {
  const providers = !!policy.providers;
  const recovery = policy.recovery?.mode === "protected";
  if (!providers && !recovery) return;
  await db.transaction().execute(async (trx) => {
    const { tenant } = policy;
    const changed = await trx
      .insertInto("IndexExportStore")
      .values({ tenant, providers, recovery })
      .onConflict((oc) =>
        oc
          .column("tenant")
          .doUpdateSet({
            providers: sql<boolean>`"IndexExportStore".providers or excluded.providers`,
            recovery: sql<boolean>`"IndexExportStore".recovery or excluded.recovery`,
          })
          .where(
            sql<boolean>`(excluded.providers and not "IndexExportStore".providers) or (excluded.recovery and not "IndexExportStore".recovery)`,
          ),
      )
      .returning("tenant")
      .executeTakeFirst();
    if (changed)
      await trx
        .updateTable("IndexErasureIntent")
        .set({ preparedAt: null })
        .where("tenant", "=", tenant)
        .execute();
  });
  await flushIndexStorage(db);
}

export async function erasureConfirmed(
  db: Kysely<Database>,
  documentId: string,
) {
  const pending = await db
    .selectFrom("IndexErasureReceipt")
    .select("tenant")
    .where("documentId", "=", documentId)
    .where("confirmedAt", "is", null)
    .limit(1)
    .executeTakeFirst();
  if (pending) return false;
  await flushIndexStorage(db);
  return true;
}

export function registerErasureWorker(db: object, wake: () => void) {
  handlers.set(db, wake);
  return () => {
    if (handlers.get(db) === wake) handlers.delete(db);
  };
}

export class PendingIndexErasure {
  constructor(
    private readonly db: Kysely<StorageDatabase>,
    private readonly documentId: string,
    private readonly requestId: string,
  ) {}

  async wait(
    deadline: number,
    signal?: AbortSignal,
    phase: "prepare" | "confirm" = "prepare",
  ) {
    const db = this.db.withTables<IntentTables>();
    handlers.get(this.db)?.();
    for (let pause = 10; ; pause = Math.min(pause * 2, 250)) {
      signal?.throwIfAborted();
      if (Date.now() >= deadline)
        throw new IndexQueryError("INDEX_UNAVAILABLE");
      const rows =
        phase === "prepare"
          ? await db
              .selectFrom("IndexErasureIntent")
              .select(["requestId", "preparedAt"])
              .where("documentId", "=", this.documentId)
              .execute()
          : await db
              .selectFrom("IndexErasureReceipt")
              .select(["requestId", "confirmedAt as preparedAt"])
              .where("documentId", "=", this.documentId)
              .execute();
      if (rows.some((row) => row.requestId !== this.requestId))
        throw new IndexQueryError("INDEX_UNAVAILABLE");
      if (rows.every((row) => row.preparedAt !== null)) return;
      await new Promise<void>((resolve) => setTimeout(resolve, pause));
    }
  }
}

export type ReserveIndexErasure = (
  documentId: string,
  requestId: string,
) => Promise<PendingIndexErasure | undefined>;

export function reserveIndexErasure(
  database: Kysely<StorageDatabase>,
  transaction: Transaction<StorageDatabase>,
  onCommit: (confirmation: PendingIndexErasure) => void,
): ReserveIndexErasure {
  return async (documentId, requestId) => {
    const trx = transaction.withTables<IntentTables>();
    const stores = await trx
      .selectFrom("IndexExportStore")
      .select("tenant")
      .orderBy("tenant")
      .execute();
    if (!stores.length) return;
    await trx
      .insertInto("IndexErasureIntent")
      .values(stores.map(({ tenant }) => ({ tenant, documentId, requestId })))
      .onConflict((oc) => oc.columns(["documentId", "tenant"]).doNothing())
      .execute();
    const intents = await trx
      .selectFrom("IndexErasureIntent")
      .select(["requestId", "preparedAt"])
      .where("documentId", "=", documentId)
      .forUpdate()
      .execute();
    if (intents.some((row) => row.requestId !== requestId))
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    const reservation = new PendingIndexErasure(
      database,
      documentId,
      requestId,
    );
    if (intents.some((row) => !row.preparedAt)) return reservation;
    onCommit(reservation);
  };
}
