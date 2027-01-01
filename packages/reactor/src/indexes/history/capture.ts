import { isRecord } from "../records.js";
import {
  deriveScopeVersioned,
  isBaseReducerVersion,
  type Action,
  type BaseReducerVersion,
  type Operation,
} from "@powerhousedao/shared/document-model";
import type { OperationsBinding } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import {
  readDocumentScope,
  resolveModuleVersionForOp,
  type ValidatedUpgrade,
} from "../../derivation/document-scope.js";
import { scopeVersions } from "../../derivation/scope-versions.js";
import { KyselyOperationStore } from "../../storage/kysely/store.js";
import type { Database as StorageDatabase } from "../../storage/kysely/types.js";
import { integer, limit, named, unavailable } from "./policy.js";
import {
  correctionRows,
  type HistoryOperation,
  type OperationStream,
} from "./replay.js";
import { throughFor, type HistorySession } from "./session.js";
import type { HistorySource } from "./types.js";

interface StreamMetadata {
  readonly protocol: BaseReducerVersion;
  readonly version: number;
  readonly documentPosition: number;
  readonly upgrades: ValidatedUpgrade[];
}

function action(value: unknown): value is Action {
  return (
    isRecord(value) &&
    named(value.id) &&
    named(value.scope) &&
    named(value.timestampUtcMs) &&
    named(value.type)
  );
}

async function streamMetadata(
  trx: Transaction<Database>,
  documentId: string,
  branch: string,
  binding: OperationsBinding,
  through: number,
  cap: number,
): Promise<StreamMetadata | undefined> {
  const { scope, documentType } = binding;
  const records = await trx
    .selectFrom("operation_index_operations as d")
    .leftJoin("Operation as stored", (join) =>
      join
        .onRef("stored.documentId", "=", "d.documentId")
        .onRef("stored.branch", "=", "d.branch")
        .onRef("stored.scope", "=", "d.scope")
        .onRef("stored.index", "=", "d.index"),
    )
    .select([
      "d.index",
      "d.timestampUtcMs",
      "d.deniedReason",
      "d.documentType",
      "stored.error",
      sql<boolean>`"d".action = "stored".action and "d"."opId" = "stored"."opId"
        and "d".skip = "stored".skip and "d".hash = "stored".hash and "d"."documentType" = "stored"."documentType"
        and "d"."deniedReason" is not distinct from "stored"."deniedReason"
        and "d"."timestampUtcMs"::timestamptz = "stored"."timestampUtcMs"`.as(
        "verified",
      ),
      sql<string>`"d".action->>'type'`.as("kind"),
      sql<unknown>`"d".action->'input'->'protocolVersions'->'base-reducer'`.as(
        "protocol",
      ),
      sql<unknown>`"d".action->'input'->'fromVersion'`.as("fromVersion"),
      sql<unknown>`"d".action->'input'->'toVersion'`.as("toVersion"),
      sql<unknown>`"d".action->'input'->'revision'`.as("revision"),
    ])
    .where("d.documentId", "=", documentId)
    .where("d.branch", "=", branch)
    .where("d.scope", "=", "document")
    .where("d.ordinal", "<=", through)
    .orderBy("d.index")
    .limit(cap + 1)
    .execute();
  if (records.length > cap) limit();
  if (!records.length) {
    const future = await trx
      .selectFrom("operation_index_operations")
      .select("ordinal")
      .where("documentId", "=", documentId)
      .where("branch", "=", branch)
      .where("scope", "=", "document")
      .where("index", "=", 0)
      .where("ordinal", ">", through)
      .where(sql<string>`action->>'type'`, "=", "CREATE_DOCUMENT")
      .executeTakeFirst();
    if (!future) unavailable();
    return;
  }
  if (
    records.some(
      (row, index) =>
        !row.verified ||
        row.index !== index ||
        row.documentType !== documentType,
    )
  )
    unavailable();
  const approved = records.filter(
    (row) =>
      row.deniedReason == null &&
      row.error == null &&
      (row.kind === "CREATE_DOCUMENT" || row.kind === "UPGRADE_DOCUMENT"),
  );
  if (!approved.length) unavailable();
  const [create, ...upgrades] = approved;
  if (
    create.kind !== "CREATE_DOCUMENT" ||
    create.index !== 0 ||
    !isBaseReducerVersion(create.protocol)
  )
    unavailable();
  if (!upgrades.length) return;
  const [seed, ...rest] = upgrades;
  if (
    seed.kind !== "UPGRADE_DOCUMENT" ||
    seed.fromVersion !== 0 ||
    !integer(seed.toVersion)
  )
    unavailable();
  const version = seed.toVersion || 1;
  const boundaries: ValidatedUpgrade[] = [];
  let previous = version;
  for (const upgrade of rest) {
    const { fromVersion, toVersion, revision } = upgrade;
    if (
      upgrade.kind !== "UPGRADE_DOCUMENT" ||
      !integer(fromVersion) ||
      !integer(toVersion)
    )
      unavailable();
    if (!fromVersion || toVersion <= fromVersion) continue;
    if (fromVersion !== previous) unavailable();
    const before = isRecord(revision) ? (revision[scope] ?? 0) : undefined;
    if (
      (revision != null && !isRecord(revision)) ||
      (before !== undefined && !integer(before))
    )
      unavailable();
    boundaries.push({
      fromVersion,
      toVersion,
      revision: before === undefined ? undefined : { [scope]: before },
      timestampUtcMs: upgrade.timestampUtcMs,
    });
    previous = toVersion;
  }
  return {
    protocol: create.protocol,
    version,
    documentPosition: records.length - 1,
    upgrades: boundaries,
  };
}

async function recordedRows(
  trx: Transaction<Database>,
  session: HistorySession,
  binding: OperationsBinding,
  documentId: string,
  position: number | undefined,
) {
  const { branch } = session.visibility.query;
  const { scope, documentType } = binding;
  const { through } = session.snapshot;
  const cap = session.policy.limits?.events ?? 100_000;
  let select = trx
    .selectFrom("operation_index_operations as log")
    .leftJoin("Operation as stored", (join) =>
      join
        .onRef("stored.documentId", "=", "log.documentId")
        .onRef("stored.branch", "=", "log.branch")
        .onRef("stored.scope", "=", "log.scope")
        .onRef("stored.index", "=", "log.index"),
    )
    .select([
      "log.documentType",
      "log.index",
      "log.opId",
      "log.ordinal",
      "log.timestampUtcMs",
      "log.skip",
      "log.hash",
      "log.action",
      "log.deniedReason",
      "stored.opId as storedOpId",
      "stored.error",
      "stored.deniedReason as storedDenial",
      "stored.documentType as storedType",
      "stored.skip as storedSkip",
      "stored.hash as storedHash",
      "stored.timestampUtcMs as storedTime",
      sql<boolean>`"log".action = "stored".action`.as("sameAction"),
    ])
    .where("log.documentId", "=", documentId)
    .where("log.branch", "=", branch)
    .where("log.scope", "=", scope)
    .where("log.ordinal", "<=", through);
  if (position !== undefined)
    select = select.where("log.index", "<=", position);
  const rows = await select
    .orderBy("log.index")
    .limit(cap + 1)
    .execute();
  if (rows.length > cap) limit();
  if (position !== undefined && rows.length !== position + 1) unavailable();
  const snapshot = await trx
    .selectFrom("DocumentSnapshot as s")
    .leftJoin("operation_index_operations as latest", (join) =>
      join
        .onRef("latest.ordinal", "=", "s.lastOperationOrdinal")
        .onRef("latest.documentId", "=", "s.documentId")
        .onRef("latest.branch", "=", "s.branch"),
    )
    .select([
      "s.lastOperationIndex",
      "s.lastOperationOrdinal",
      "latest.scope as producer",
    ])
    .where("s.documentId", "=", documentId)
    .where("s.branch", "=", branch)
    .where("s.scope", "=", scope)
    .executeTakeFirst();
  if (snapshot && Number(snapshot.lastOperationOrdinal) <= through) {
    if (!snapshot.producer) unavailable();
    if (
      snapshot.producer === scope &&
      snapshot.lastOperationIndex >= rows.length &&
      position === undefined
    )
      unavailable();
  }
  const missing = await trx
    .selectFrom("Operation as op")
    .leftJoin("operation_index_operations as log", (join) =>
      join
        .onRef("op.documentId", "=", "log.documentId")
        .onRef("op.branch", "=", "log.branch")
        .onRef("op.scope", "=", "log.scope")
        .onRef("op.index", "=", "log.index"),
    )
    .select("op.index")
    .where("op.documentId", "=", documentId)
    .where("op.branch", "=", branch)
    .where("op.scope", "in", [scope, "document"])
    .where("log.ordinal", "is", null)
    .$if(position !== undefined, (query) =>
      query.where((eb) =>
        eb.or([
          eb("op.scope", "=", "document"),
          eb("op.index", "<=", position ?? -1),
        ]),
      ),
    )
    .executeTakeFirst();
  if (missing) unavailable();
  const metadata = await streamMetadata(
    trx,
    documentId,
    branch,
    binding,
    through,
    cap,
  );
  if (!metadata) {
    if (rows.length || (position !== undefined && position >= 0)) unavailable();
    return;
  }
  const operations: HistoryOperation[] = [];
  for (const row of rows) {
    session.signal.throwIfAborted();
    if (
      row.documentType !== documentType ||
      row.storedType !== documentType ||
      row.storedOpId !== row.opId ||
      row.storedSkip !== row.skip ||
      row.storedHash !== row.hash ||
      !row.sameAction ||
      row.storedDenial !== row.deniedReason ||
      !row.storedTime ||
      new Date(row.storedTime).getTime() !== Date.parse(row.timestampUtcMs) ||
      !action(row.action)
    )
      unavailable();
    const operation: Operation = {
      id: row.opId,
      index: row.index,
      skip: row.skip,
      timestampUtcMs: row.timestampUtcMs,
      hash: row.hash,
      action: row.action,
      ...(row.error != null && { error: row.error }),
      ...(row.deniedReason != null && { deniedReason: row.deniedReason }),
    };
    const version = resolveModuleVersionForOp(
      operation.index,
      operation.timestampUtcMs,
      scope,
      metadata.upgrades,
      metadata.version,
    );
    if (!version) unavailable();
    operations.push({ operation, ordinal: Number(row.ordinal), version });
  }
  return {
    protocol: metadata.protocol,
    operations,
    documentPosition: metadata.documentPosition,
  };
}

async function correctedFailures(
  session: HistorySession,
  documentId: string,
  scope: string,
  documentPosition: number,
  rows: HistoryOperation[],
) {
  const { context, query } = session.visibility;
  const { registry } = context.store;
  const store =
    context.parts.writeSide?.revisions ??
    new KyselyOperationStore(session.db as unknown as Kysely<StorageDatabase>);
  const read = await readDocumentScope(
    store,
    registry,
    undefined,
    documentId,
    query.branch,
    documentPosition,
    session.signal,
  );
  session.signal.throwIfAborted();
  if (
    read.lastDocumentScopeOperation?.index !== documentPosition ||
    read.document.header.protocolVersions?.["base-reducer"] !== 3
  )
    unavailable();
  const versions = scopeVersions(
    registry,
    read.document.header,
    scope,
    read.validatedUpgrades,
    read.pendingUpgrades,
    read.validatedUpgrades.at(-1)?.toVersion ?? rows[0].version,
  );
  if (rows.some((row) => versions.versionOf(row.operation) !== row.version))
    unavailable();
  const failures = new Set<number>();
  const operations = correctionRows(rows.map((row) => row.operation));
  deriveScopeVersioned(read.document, operations, versions, scope, (row) =>
    failures.add(row.index),
  );
  return failures;
}

export async function captureStream(
  session: HistorySession,
  source: HistorySource,
  binding: OperationsBinding,
  documentId: string,
): Promise<OperationStream | undefined> {
  const position = throughFor(session, source, documentId);
  const rows = await session.db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute((trx) =>
      recordedRows(trx, session, binding, documentId, position),
    );
  if (!rows) return;
  const { protocol, operations, documentPosition } = rows;
  const corrected =
    protocol === 3 &&
    binding.history === "effective" &&
    operations.some(
      ({ operation }) =>
        operation.skip > 0 || operation.action.type === "RETRACT",
    );
  const effectiveFailures = corrected
    ? await correctedFailures(
        session,
        documentId,
        binding.scope,
        documentPosition,
        operations,
      )
    : undefined;
  return {
    protocol,
    operations,
    effectiveFailures,
    origin: session.origin,
    documentId,
    branch: session.visibility.query.branch,
  };
}
