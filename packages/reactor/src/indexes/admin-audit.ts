import { IndexQueryError } from "document-model";
import type { Kysely } from "kysely";
import { v4 as uuid } from "uuid";
import type { Database } from "../core/types.js";
import type { IndexAdminPermission } from "./admin-types.js";
import type { IndexHostPolicy } from "./catalog.js";

export async function auditAdmin(
  db: Kysely<Database>,
  policy: IndexHostPolicy,
  actor: string,
  action: IndexAdminPermission,
  outcome: "allowed" | "denied" | "failed",
) {
  const now = Date.now();
  const retention = policy.auditRetentionMs ?? 30 * 24 * 60 * 60 * 1000;
  if (
    !Number.isSafeInteger(retention) ||
    retention <= 0 ||
    now + retention > 8.64e15
  )
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  const expired = db
    .selectFrom("IndexAudit")
    .select("correlation")
    .where("expiresAt", "<=", new Date(now))
    .orderBy("expiresAt")
    .limit(32)
    .forUpdate()
    .skipLocked();
  await db
    .deleteFrom("IndexAudit")
    .where("correlation", "in", expired)
    .execute();
  await db
    .insertInto("IndexAudit")
    .values({
      correlation: uuid(),
      tenant: policy.tenant,
      actor,
      action,
      revision: policy.revision,
      outcome,
      expiresAt: new Date(now + retention),
    })
    .execute();
}
