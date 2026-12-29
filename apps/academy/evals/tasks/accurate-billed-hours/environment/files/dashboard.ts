import type { IRelationalDb } from "@powerhousedao/shared/processors";
import type { DB } from "./processors/billing/migrations.js";
import { Billing } from "./processors/billing/processor.js";

export function billableEntries(clientDriveId: string, db: IRelationalDb) {
  return db
    .queryNamespace<DB>(Billing.getNamespace(clientDriveId))
    .selectFrom("billable_entries")
    .selectAll()
    .orderBy("document_id")
    .orderBy("entry_id")
    .execute();
}
