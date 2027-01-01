import type {
  AuthSubject,
  OperationWithContext,
} from "@powerhousedao/shared/document-model";
import { indexDigest, IndexQueryError } from "document-model";
import type { Kysely, Selectable } from "kysely";
import type { Database } from "../core/types.js";
import type { Job } from "../queue/types.js";
import type { OperationIndexOperationRow } from "../storage/kysely/types.js";

export type IndexBarrierOrigin = readonly [
  tenant: string,
  store: string,
  incarnation: string,
  logIncarnation: string,
];
export interface IndexBarrierOccurrence {
  readonly origin: IndexBarrierOrigin;
  readonly documentId: string;
  readonly documentType: string;
  readonly branch: string;
  readonly scope: string;
  readonly operationIndex: number;
  readonly operationId: string;
  readonly ordinal: number;
  readonly contentDigest: string;
  readonly relationship?: {
    readonly sourceId: string;
    readonly targetId: string;
    readonly kind: "ADD_RELATIONSHIP" | "REMOVE_RELATIONSHIP";
  };
  readonly mappedFrom?: IndexBarrierOccurrence;
}
export interface IndexBarrierMapping {
  readonly source: IndexBarrierOccurrence;
  readonly localOrdinal: number;
  readonly localContentDigest: string;
}
export interface IndexBarrierDelegation {
  readonly reference: string;
  readonly subject: AuthSubject;
  readonly expiresAt: number;
  readonly route: string;
  readonly sourceDigest: string;
  readonly mappings: readonly IndexBarrierMapping[];
}
export interface IndexBarrierDelegate {
  resolve(
    reference: string,
    subject: AuthSubject,
    route: string,
  ): Promise<IndexBarrierDelegation>;
}

export type Receipt = Selectable<Database["IndexBarrier"]>;
export function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export function samePrincipal(a: AuthSubject, b: AuthSubject) {
  return (
    (a.address ?? "") === (b.address ?? "") && (a.key ?? "") === (b.key ?? "")
  );
}

export function principal({ address, key }: AuthSubject): string {
  if (!address && !key) return unavailable();
  return indexDigest([
    address === "" ? null : (address ?? null),
    key === "" ? null : (key ?? null),
  ]);
}

export function writer(job: Job): AuthSubject | undefined {
  if (job.kind !== "mutation" || !job.actions.length) return;
  let owner: AuthSubject | undefined;
  for (const action of job.actions) {
    const context = action.context;
    const signer: Partial<NonNullable<typeof context>["signer"]> | undefined =
      context?.signer;
    const address = signer?.user?.address;
    const key = signer?.app?.key;
    if (!signer?.signatures?.length || (!address && !key)) return;
    if (owner && !samePrincipal(owner, { address, key })) return;
    owner = { address, key };
  }
  return owner;
}

function relationship(action: unknown): IndexBarrierOccurrence["relationship"] {
  if (
    !action ||
    typeof action !== "object" ||
    !("type" in action) ||
    (action.type !== "ADD_RELATIONSHIP" &&
      action.type !== "REMOVE_RELATIONSHIP")
  )
    return;
  if (!("input" in action) || !action.input || typeof action.input !== "object")
    return;
  const input = action.input;
  if (
    "sourceId" in input &&
    typeof input.sourceId === "string" &&
    "targetId" in input &&
    typeof input.targetId === "string"
  ) {
    return {
      kind: action.type,
      sourceId: input.sourceId,
      targetId: input.targetId,
    };
  }
}

function occurrence(
  origin: IndexBarrierOrigin,
  row: OperationIndexOperationRow,
): IndexBarrierOccurrence {
  const {
    documentId,
    branch,
    scope,
    documentType,
    opId: operationId,
    index: operationIndex,
    skip,
    hash,
    deniedReason,
    action,
  } = row;
  const ordinal = Number(row.ordinal);
  if (
    !Number.isSafeInteger(ordinal) ||
    ordinal < 1 ||
    !operationId ||
    !Number.isSafeInteger(operationIndex) ||
    operationIndex < 0
  )
    unavailable();
  const contentDigest = indexDigest([
    documentType,
    operationId,
    row.timestampUtcMs,
    skip,
    hash,
    deniedReason ?? null,
    action,
  ]);
  const link = relationship(action);
  return {
    origin,
    documentId,
    documentType,
    branch,
    scope,
    operationId,
    operationIndex,
    ordinal,
    contentDigest,
    ...(link && { relationship: link }),
  };
}

async function byOrdinal(
  database: Kysely<Database>,
  origin: IndexBarrierOrigin,
  ordinals: readonly number[],
) {
  const rows = new Map<number, IndexBarrierOccurrence>();
  for (let i = 0; i < ordinals.length; i += 1000) {
    const chunk = await database
      .selectFrom("operation_index_operations")
      .selectAll()
      .where("ordinal", "in", ordinals.slice(i, i + 1000))
      .execute();
    for (const row of chunk)
      rows.set(Number(row.ordinal), occurrence(origin, row));
  }
  return ordinals.map((ordinal) => rows.get(ordinal) ?? unavailable());
}

export async function capturedOccurrences(
  database: Kysely<Database>,
  origin: IndexBarrierOrigin,
  operations: readonly OperationWithContext[],
) {
  const ordinals = operations.map((entry) => Number(entry.context.ordinal));
  const observed = await byOrdinal(database, origin, ordinals);
  for (const [i, event] of operations.entries()) {
    const local = observed[i];
    if (
      local.documentId !== event.context.documentId ||
      local.documentType !== event.context.documentType ||
      local.scope !== event.context.scope ||
      local.branch !== event.context.branch ||
      local.operationId !== event.operation.id ||
      local.operationIndex !== event.operation.index
    )
      unavailable();
  }
  return observed;
}

export async function recordedOccurrences(
  database: Kysely<Database>,
  origin: IndexBarrierOrigin,
  receipt: Receipt,
) {
  const rows = await database
    .selectFrom("IndexBarrierPosition as proof")
    .innerJoin(
      "operation_index_operations as operation",
      "proof.ordinal",
      "operation.ordinal",
    )
    .selectAll("operation")
    .select([
      "proof.position",
      "proof.targetId",
      "proof.documentId as recordedDocumentId",
    ])
    .where("proof.reference", "=", receipt.reference)
    .orderBy("proof.position")
    .execute();
  if (rows.length !== receipt.count) unavailable();
  return rows.map((row, i) => {
    const actual = occurrence(origin, row);
    if (
      row.position !== i ||
      actual.documentId !== row.recordedDocumentId ||
      (actual.relationship?.targetId ?? null) !== row.targetId
    )
      unavailable();
    return actual;
  });
}

function remoteOrigin(
  value: unknown,
  local: IndexBarrierOrigin,
): value is IndexBarrierOrigin {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value[0] === local[0] &&
    value.every((part) => typeof part === "string" && part.length > 0) &&
    value.some((part, i) => part !== local[i])
  );
}

export async function mappedOccurrences(
  database: Kysely<Database>,
  origin: IndexBarrierOrigin,
  mappings: readonly IndexBarrierMapping[],
) {
  const local = await byOrdinal(
    database,
    origin,
    mappings.map((mapping) => mapping.localOrdinal),
  );
  return mappings.map(({ source, localContentDigest }, i) => {
    const target = local[i];
    if (
      !remoteOrigin(source.origin, origin) ||
      !/^sha256:[0-9a-f]{64}$/.test(source.contentDigest) ||
      !Number.isSafeInteger(source.ordinal) ||
      source.ordinal < 1 ||
      !Number.isSafeInteger(source.operationIndex) ||
      source.operationIndex < 0 ||
      target.contentDigest !== localContentDigest ||
      source.operationId !== target.operationId ||
      source.documentId !== target.documentId ||
      source.documentType !== target.documentType ||
      source.branch !== target.branch ||
      source.scope !== target.scope
    )
      unavailable();
    return { ...target, mappedFrom: source };
  });
}
