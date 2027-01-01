import {
  garbageCollectV2,
  operationOutcome,
  positionalOperations,
  retractedActionIds,
  retractionTarget,
  type BaseReducerVersion,
  type Operation,
} from "@powerhousedao/shared/document-model";
import {
  canonicalIndexJson,
  indexDigest,
  normalizeIndexScalar,
  historyBucketBounds,
  type HistoryDisposition,
  type IndexScalar,
  type OperationsBinding,
} from "document-model";
import type { IndexBarrierOrigin } from "../barrier-evidence.js";
import { integer, named, unavailable } from "./policy.js";
import type { HistoryEventPosition } from "./types.js";

export interface HistoryOperation {
  readonly operation: Operation;
  readonly ordinal: number;
  readonly version: number;
}

export interface OperationStream {
  readonly origin: IndexBarrierOrigin;
  readonly documentId: string;
  readonly branch: string;
  readonly protocol: BaseReducerVersion;
  readonly operations: readonly HistoryOperation[];
  readonly effectiveFailures?: ReadonlySet<number>;
}

interface Corrections {
  readonly corrects: number[];
  readonly correctedBy: number[];
}
export interface ReplayedEvent {
  readonly position: HistoryEventPosition;
  readonly content: string;
  readonly disposition: HistoryDisposition;
  readonly links: Corrections;
  readonly eventType: string;
  readonly itemId: string;
  readonly projected: string | null;
}

export function occurrenceIdentity(
  origin: IndexBarrierOrigin,
  documentId: string,
  branch: string,
  scope: string,
  index: number,
): string {
  return indexDigest([origin, documentId, branch, scope, index]);
}

function project(
  binding: OperationsBinding,
  row: HistoryOperation,
  disposition: HistoryDisposition,
): string | null {
  const { operation, version } = row;
  const eventType = operation.action.type;
  if (version !== binding.version || !Object.hasOwn(binding.events, eventType))
    return null;
  const audit = binding.history === "recorded";
  if (!audit && disposition !== "applied") return null;
  const rejected = disposition === "denied" || disposition === "failed";
  if (rejected && binding.time !== "timestampUtcMs") return null;
  const input = operation.action.input;
  const fields: Record<string, IndexScalar> = {};
  try {
    for (const [name, field] of Object.entries(binding.events[eventType])) {
      const descriptor =
        !rejected && input !== null && typeof input === "object"
          ? Object.getOwnPropertyDescriptor(input, name)
          : undefined;
      const value: unknown =
        descriptor && "value" in descriptor ? descriptor.value : null;
      fields[name] = rejected ? null : normalizeIndexScalar(field, value);
    }
    const timestamp =
      binding.time === "timestampUtcMs"
        ? operation.timestampUtcMs
        : fields[binding.time.input];
    const eventTime = normalizeIndexScalar(
      { type: "DateTime", codec: "datetime-v1", nullable: false },
      timestamp,
    );
    if (typeof eventTime !== "string") return "";
    return canonicalIndexJson({
      ...fields,
      eventType,
      eventTime,
      ...(binding.bucket && historyBucketBounds(eventTime, binding.bucket)),
      ...(audit && {
        origin: binding.origin,
        position: operation.index,
        logicalId: operation.id,
        disposition,
      }),
    });
  } catch {
    return "";
  }
}

export function correctionRows(rows: readonly Operation[]) {
  return rows.map((row) =>
    row.action.type === "RETRACT" && row.error !== undefined
      ? { ...row, deniedReason: "failed correction" }
      : row,
  );
}

function livePositions(
  rows: Operation[],
  protocol: BaseReducerVersion,
  links: Corrections[],
) {
  function link(target: number, correction: number) {
    links[target].correctedBy.push(correction);
    links[correction].corrects.push(target);
  }
  const chain = protocol === 2;
  const rewound = positionalOperations(
    rows.map((op) => ({
      index: op.index,
      skip: chain && op.action.type === "NOOP" ? 0 : op.skip,
    })),
  );
  for (const row of rewound) {
    for (let i = row.index - row.skip; i < row.index; i++) link(i, row.index);
  }
  const ordered = rewound.map((row) => rows[row.index]);
  if (chain) {
    const active = garbageCollectV2(ordered);
    const positions = new Set(active.map((row) => row.index));
    const pending: number[] = [];
    for (let i = ordered.length - 1; i >= 0; i--) {
      const row = ordered[i];
      if (row.action.type === "NOOP" && row.skip > 0) pending.push(row.index);
      else if (!positions.has(row.index))
        link(row.index, pending.pop() ?? unavailable());
    }
    return { positions, retracted: new Set<string>() };
  }
  const positions = new Set(ordered.map((row) => row.index));
  if (protocol === 1) return { positions, retracted: new Set<string>() };
  const eligible = correctionRows(ordered);
  const retracted = retractedActionIds(eligible);
  const targets = new Map<string, number[]>();
  for (const row of ordered) {
    const key = row.action.id;
    const indices = targets.get(key) ?? [];
    indices.push(row.index);
    targets.set(key, indices);
  }
  for (const row of eligible) {
    const target = retractionTarget(row);
    if (!target || row.deniedReason !== undefined || target === row.action.id)
      continue;
    for (const index of targets.get(target) ?? []) link(index, row.index);
  }
  return { positions, retracted };
}

export function replayHistory(
  binding: OperationsBinding,
  stream: OperationStream,
): ReplayedEvent[] {
  const { origin, documentId, branch, operations, protocol } = stream;
  const { scope } = binding;
  const rows = operations.map(({ operation, ordinal, version }, i) => {
    if (
      !integer(ordinal, 1) ||
      !integer(version, 1) ||
      operation.index !== i ||
      !integer(operation.skip) ||
      operation.skip > i ||
      !named(operation.id) ||
      !named(operation.action.id) ||
      !named(operation.action.type) ||
      operation.action.scope !== scope
    )
      unavailable();
    return operation;
  });
  const links = rows.map((): Corrections => ({
    corrects: [],
    correctedBy: [],
  }));
  const { positions, retracted } = livePositions(rows, protocol, links);
  const copies = new Map<string, number>();
  const output: ReplayedEvent[] = [];
  let effectiveIndex = 0;
  for (const row of operations) {
    const { operation, ordinal } = row;
    const { index, action, id, skip, timestampUtcMs, hash } = operation;
    const status = operationOutcome(operation).kind;
    const failed =
      binding.history === "effective" &&
      stream.effectiveFailures &&
      action.type !== "RETRACT"
        ? stream.effectiveFailures.has(index)
        : status === "reducer-error";
    const disposition: HistoryDisposition =
      status === "denied"
        ? "denied"
        : failed
          ? "failed"
          : !positions.has(index)
            ? "superseded"
            : retracted.has(action.id)
              ? "retracted"
              : ["NOOP", "RETRACT", "UNDO", "REDO"].includes(action.type)
                ? "correction"
                : "applied";
    const occurrence = occurrenceIdentity(
      origin,
      documentId,
      branch,
      scope,
      index,
    );
    const copy = copies.get(id) ?? 0;
    if (disposition === "applied") copies.set(id, copy + 1);
    const itemId =
      binding.history === "recorded"
        ? occurrence
        : indexDigest([documentId, branch, scope, id, copy]);
    const content = indexDigest([
      origin,
      documentId,
      branch,
      scope,
      index,
      id,
      ordinal,
      timestampUtcMs,
      skip,
      hash,
      action,
    ]);
    const position: HistoryEventPosition = {
      origin,
      documentId,
      branch,
      scope,
      index,
      ordinal,
      occurrence,
      logicalId: id,
      ...(disposition === "applied" &&
        binding.history === "effective" && {
          effectiveIndex: effectiveIndex++,
        }),
    };
    output.push({
      position,
      content,
      disposition,
      links: links[index],
      eventType: action.type,
      itemId,
      projected: project(binding, row, disposition),
    });
  }
  return output;
}
