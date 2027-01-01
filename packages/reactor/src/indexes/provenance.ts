import { isRecord } from "./records.js";
import { normalizeDocumentModelVersion } from "@powerhousedao/shared/document-model";

export interface ScopeProvenance {
  readonly executed: number | null;
  readonly producer: number | null;
  readonly verified: boolean;
  readonly created?: boolean;
  readonly unseeded?: boolean;
  readonly unseededScopes?: readonly string[];
  readonly repair?: "rebuildView";
}

export const domainScopes = ["global", "local"] as const;

function version(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function sourceVersion(scope: unknown): number | null {
  if (!isRecord(scope)) return null;
  const value = scope.version;
  return value == null || value === 0 || version(value)
    ? normalizeDocumentModelVersion(value)
    : null;
}

export function provenance(metadata: unknown): ScopeProvenance | undefined {
  if (!isRecord(metadata) || !isRecord(metadata.indexSource)) return;
  const {
    producer,
    executed,
    verified,
    created,
    unseeded,
    unseededScopes,
    repair,
  } = metadata.indexSource;
  if (
    typeof verified !== "boolean" ||
    (producer !== null && !version(producer)) ||
    (executed !== null && !version(executed)) ||
    (verified && (executed === null || producer !== executed))
  )
    return;
  return {
    producer,
    executed,
    verified,
    ...(created === true && { created }),
    ...(unseeded === true && { unseeded }),
    ...(Array.isArray(unseededScopes) && {
      unseededScopes: domainScopes.filter((scope) =>
        unseededScopes.includes(scope),
      ),
    }),
    ...(repair === "rebuildView" && { repair }),
  };
}

export function sourceUnseeded(metadata: unknown, scope: string): boolean {
  const source = provenance(metadata);
  return (
    source?.created === true &&
    source.verified &&
    (source.unseededScopes?.includes(scope) ?? source.unseeded === true)
  );
}

export function withProvenance(
  metadata: unknown,
  indexSource: ScopeProvenance,
) {
  return { ...(isRecord(metadata) && metadata), indexSource };
}

export function creationMetadata(
  previous: unknown,
  executed: number | null,
  created: boolean,
  unseededScopes: readonly string[],
) {
  const unseeded = domainScopes.filter((scope) =>
    unseededScopes.includes(scope),
  );
  return withProvenance(previous, {
    executed,
    producer: executed,
    verified: executed !== null,
    created,
    unseeded: unseeded.length === domainScopes.length,
    unseededScopes: unseeded,
  });
}

export function recordFirstSeed(metadata: unknown, scope: string) {
  const creation = provenance(metadata);
  if (!creation || !sourceUnseeded(metadata, scope)) return;
  return creationMetadata(
    metadata,
    creation.executed,
    true,
    domainScopes.filter(
      (other) => other !== scope && sourceUnseeded(metadata, other),
    ),
  );
}

export function snapshotMetadata(
  scope: string,
  previous: { metadata: unknown } | undefined,
  document: unknown,
  action: { type: string; input?: unknown },
  denied: boolean,
  migrated: boolean,
  firstSeed = false,
): unknown {
  const original = previous?.metadata ?? null;
  if (
    denied ||
    (scope !== "global" && scope !== "local" && scope !== "document")
  )
    return original;
  const old = provenance(original);
  const executed = sourceVersion(document);
  const upgrade = action.type === "UPGRADE_DOCUMENT";
  const input = upgrade && isRecord(action.input) ? action.input : {};
  const initial = isRecord(input.initialState) ? input.initialState : undefined;
  const created = action.type === "CREATE_DOCUMENT";
  if (scope === "document") {
    const unseeded = domainScopes.filter(
      (name) =>
        created ||
        (sourceUnseeded(original, name) &&
          !migrated &&
          !isRecord(initial?.[name])),
    );
    return creationMetadata(
      original,
      executed,
      created || old?.created === true,
      unseeded,
    );
  }

  const seed =
    isRecord(initial?.[scope]) &&
    input.toVersion !== undefined &&
    sourceVersion({ version: input.toVersion }) === executed;
  const verified =
    executed !== null &&
    (seed ||
      firstSeed ||
      (old?.verified === true &&
        (migrated
          ? old.producer === input.fromVersion && input.toVersion === executed
          : !upgrade && old.producer === executed)));
  return withProvenance(original, {
    executed,
    producer: verified ? executed : (old?.producer ?? null),
    verified,
    ...(!verified && old?.repair && { repair: old.repair }),
  });
}
