import { lockIndexSources } from "./writer.js";
import { canonicalIndexJson } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import type { IProtocolGate } from "../protocol/gate.js";
import type { DocumentSnapshotRow } from "../read-models/types.js";
import type { IDocumentModelRegistry } from "../registry/interfaces.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../storage/kysely/document-purges.js";
import { replaySources } from "./certification-replay.js";
import {
  domainScopes,
  provenance,
  sourceUnseeded,
  sourceVersion,
} from "./provenance.js";

export interface CertificationContext {
  readonly registry: IDocumentModelRegistry;
  readonly gate: IProtocolGate;
}

type Observed = Pick<
  DocumentSnapshotRow,
  | "branch"
  | "documentId"
  | "documentType"
  | "scope"
  | "isDeleted"
  | "content"
  | "metadata"
>;

export interface CertificationSnapshot extends Observed {
  readonly id: string;
  readonly rowVersion: string;
  readonly lastOperationOrdinal: number;
  readonly lastOperationIndex: number;
  readonly lastOperationHash: string;
}

export interface MetadataUpdate {
  readonly row: CertificationSnapshot;
  readonly metadata: unknown;
}

function snapshots(
  trx: Transaction<Database>,
  source: Observed,
  scopes: readonly string[],
) {
  return trx
    .selectFrom("DocumentSnapshot")
    .where("documentId", "=", source.documentId)
    .where("branch", "=", source.branch)
    .where("scope", "in", scopes)
    .select([
      "id",
      "scope",
      sql<string>`xmin::text || ':' || ctid::text`.as("rowVersion"),
    ]);
}

async function stamp(
  db: Kysely<Database>,
  captured: readonly CertificationSnapshot[],
  updates: readonly MetadataUpdate[],
  scopes: readonly string[],
): Promise<boolean> {
  const first = captured[0];
  return db.transaction().execute(async (trx) => {
    await acquirePurgeLocks(trx, [first.documentId], "shared");
    await lockIndexSources(trx, [first.documentId]);
    if ((await findPurged(trx, [first.documentId])).size) return false;
    const current = await snapshots(trx, first, scopes)
      .orderBy("scope")
      .forUpdate()
      .skipLocked()
      .execute();
    if (
      current.length !== captured.length ||
      current.some(
        (row, i) =>
          row.id !== captured[i].id ||
          row.rowVersion !== captured[i].rowVersion,
      )
    )
      return false;
    for (const { row, metadata } of updates) {
      await trx
        .updateTable("DocumentSnapshot")
        .set({ metadata })
        .where("id", "=", row.id)
        .execute();
    }
    return true;
  });
}

export async function certifyIndexSources(
  db: Kysely<Database>,
  context: CertificationContext,
  observed: readonly Observed[],
  scopes: readonly string[],
): Promise<boolean> {
  const source = observed.find((row) => row.scope === "document");
  const version = sourceVersion(source?.content);
  if (!source || version === null || observed.some((row) => row.isDeleted))
    return false;
  const domains = domainScopes.filter((scope) => {
    if (!scopes.includes(scope)) return false;
    const row = observed.find((item) => item.scope === scope);
    if (!row) return !sourceUnseeded(source.metadata, scope);
    const proof = provenance(row.metadata);
    return !proof?.verified || proof.producer !== version;
  });
  if (!domains.length) return false;
  const required = ["header", "document", ...domains];
  const evidence = await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const captured = await snapshots(trx, source, required)
        .select([
          "branch",
          "documentId",
          "documentType",
          "content",
          "metadata",
          "isDeleted",
          "lastOperationOrdinal",
          "lastOperationIndex",
          "lastOperationHash",
        ])
        .orderBy("scope")
        .execute();
      if (
        captured.some(
          (row) => row.isDeleted || row.documentType !== source.documentType,
        )
      )
        return;
      const updates = await replaySources(
        trx,
        context,
        captured,
        domains,
        version,
      );
      return { captured, updates };
    });
  if (!evidence) return false;
  const updates = evidence.updates.filter(
    ({ row, metadata }) =>
      canonicalIndexJson(row.metadata) !== canonicalIndexJson(metadata),
  );
  return updates.length > 0 && stamp(db, evidence.captured, updates, required);
}
