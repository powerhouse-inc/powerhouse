import { indexDigest } from "document-model";
import { sql, type Kysely } from "kysely";
import type { Database } from "../../core/types.js";
import { indexSchema } from "../../storage/migrations/index-schema.js";
import type { IndexRecoveryInventory } from "./types.js";

const pageSize = 256;

interface InventoryRow {
  readonly [key: string]: string | number;
  readonly fingerprint: string;
}

async function measure(
  tx: Kysely<Database>,
  signal?: AbortSignal,
): Promise<IndexRecoveryInventory> {
  const schema = indexSchema(tx);
  const table = async (
    name: string,
    keys: string[],
    omit: string[] = [],
    timestamp?: string,
  ) => {
    const order = sql.join(keys.map((key) => sql.id(key)));
    const fields = omit.length
      ? sql`to_jsonb(item) - ${omit}::text[]`
      : sql`to_jsonb(item)`;
    const body = timestamp
      ? sql`${fields} || jsonb_build_object(${timestamp}::text,extract(epoch from ${sql.id(timestamp)}))`
      : fields;
    let cursor: InventoryRow | undefined;
    let digest = indexDigest(["index-inventory", 1, name]);
    for (;;) {
      signal?.throwIfAborted();
      const page = cursor
        ? sql`where (${order}) > (${sql.join(keys.map((key) => cursor![key]))})`
        : sql``;
      const { rows }: { rows: InventoryRow[] } = await sql<InventoryRow>`
        select ${order}, encode(sha256(convert_to((${body})::text,'UTF8')), 'hex') as fingerprint
        from ${schema}.${sql.id(name)} as item ${page}
        order by ${order} limit ${pageSize}
      `.execute(tx);
      if (rows.length)
        digest = indexDigest([digest, ...rows.map((row) => row.fingerprint)]);
      if (rows.length < pageSize) return digest;
      cursor = rows[rows.length - 1];
    }
  };
  const timestamps = ["id", "createdAt", "updatedAt"];
  return {
    acceptedWrites: indexDigest([
      await table(
        "Operation",
        ["documentId", "scope", "branch", "index"],
        ["id", "jobId", "writeTimestampUtcMs"],
        "timestampUtcMs",
      ),
      await table(
        "operation_index_operations",
        ["ordinal"],
        ["writeTimestampUtcMs"],
      ),
    ]),
    snapshots: indexDigest([
      await table(
        "DocumentSnapshot",
        ["documentId", "scope", "branch"],
        ["id", "lastUpdatedAt", "snapshotVersion"],
        "deletedAt",
      ),
      await table(
        "Keyframe",
        ["documentId", "scope", "branch", "revision"],
        ["id", "createdAt"],
      ),
      await table("WriteIdentity", ["documentId", "branch"]),
      await table(
        "SlugMapping",
        ["slug", "scope", "branch"],
        ["createdAt", "updatedAt"],
      ),
    ]),
    erasures: await table(
      "document_purges",
      ["documentId"],
      ["removedRows", "purgedAtUtc"],
    ),
    permissions: indexDigest([
      await table(
        "DocumentPermission",
        ["documentId", "userAddress"],
        timestamps,
      ),
      await table(
        "OperationUserPermission",
        ["documentId", "operationType", "userAddress"],
        timestamps,
      ),
      await table("DocumentProtection", ["documentId"], timestamps),
      await table("IndexRestrictionSet", ["tenant", "revision"]),
      await table(
        "IndexWithdrawal",
        ["authority"],
        ["attemptedAt", "recordedAt", "completedAt"],
      ),
    ]),
    placement: indexDigest([
      await table(
        "DocumentRelationship",
        ["sourceId", "targetId", "relationshipType", "id"],
        timestamps,
      ),
      await table("document_collections", ["documentId", "collectionId"]),
    ]),
  };
}

export async function measureIndexRecovery(
  db: Kysely<Database>,
  signal?: AbortSignal,
): Promise<IndexRecoveryInventory> {
  if (db.isTransaction) return measure(db, signal);
  return db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute((trx) => measure(trx, signal));
}
