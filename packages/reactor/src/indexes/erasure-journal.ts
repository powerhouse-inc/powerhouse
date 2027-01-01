import { sql } from "kysely";
import type { ModelIndexReadModel } from "./read-model.js";
import { getIndexAdmission, isIndexStoreCurrent } from "./recovery/fence.js";
import { invalidatePositions } from "./cursors.js";
import { flushIndexStorage } from "./durability.js";

export async function prepareErasure(
  store: ModelIndexReadModel,
  documentId: string,
  requestId: string,
  signal: AbortSignal,
) {
  const {
    database,
    providers,
    policy: { tenant },
  } = store;
  const admission = getIndexAdmission(database);
  const required = await database
    .selectFrom("IndexExportStore")
    .selectAll()
    .where("tenant", "=", tenant)
    .executeTakeFirst();
  if (!required || !isIndexStoreCurrent(database)) return false;
  if (required.recovery) {
    if (!admission?.prepareErasure) return false;
    await admission.prepareErasure(documentId, requestId, signal);
    signal.throwIfAborted();
  }
  if (required.providers) {
    if (!providers) return false;
    await providers.preparePurge(documentId, requestId);
  }
  if (signal.aborted || !isIndexStoreCurrent(database)) return false;
  invalidatePositions(store, documentId);
  return database.transaction().execute(async (trx) => {
    const enrolled = await trx
      .selectFrom("IndexExportStore")
      .selectAll()
      .where("tenant", "=", tenant)
      .forShare()
      .executeTakeFirst();
    if (
      enrolled?.recovery !== required.recovery ||
      enrolled.providers !== required.providers
    )
      return false;
    await trx
      .updateTable("IndexErasureIntent")
      .set({ preparedAt: sql<Date>`clock_timestamp()` })
      .where("tenant", "=", tenant)
      .where("documentId", "=", documentId)
      .where("requestId", "=", requestId)
      .execute();
    return true;
  });
}

export async function confirmErasure(
  store: ModelIndexReadModel,
  documentId: string,
  requestId: string,
  signal: AbortSignal,
) {
  const {
    database,
    providers,
    policy: { tenant },
  } = store;
  const admission = getIndexAdmission(database);
  const canConfirm = () => !signal.aborted && isIndexStoreCurrent(database);
  if (!canConfirm()) return false;
  const receipt = await database
    .selectFrom("IndexErasureReceipt")
    .selectAll()
    .where("tenant", "=", tenant)
    .where("documentId", "=", documentId)
    .executeTakeFirst();
  if (!receipt || receipt.completedAt) return true;
  if (receipt.requestId !== requestId) return false;
  const update = database
    .updateTable("IndexErasureReceipt")
    .where("tenant", "=", tenant)
    .where("documentId", "=", documentId)
    .where("requestId", "=", requestId);
  if (!receipt.confirmedAt) {
    await flushIndexStorage(database);
    if (!canConfirm()) return false;
    if (receipt.recovery) {
      if (!admission?.confirmErasure) return false;
      await admission.confirmErasure(documentId, requestId, signal);
      signal.throwIfAborted();
    }
    if (receipt.providers) {
      if (!providers) return false;
      await providers.confirmPurge(documentId, requestId);
    }
    if (!canConfirm()) return false;
    await update
      .set({ confirmedAt: sql<Date>`clock_timestamp()` })
      .where("confirmedAt", "is", null)
      .execute();
  }
  if (
    receipt.providers &&
    (!providers || !(await providers.erasureComplete(documentId)))
  )
    return false;
  if (!canConfirm()) return false;
  await update
    .set({ completedAt: sql<Date>`clock_timestamp()` })
    .where("completedAt", "is", null)
    .execute();
  return true;
}
