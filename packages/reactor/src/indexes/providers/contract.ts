import {
  canonicalIndexJson,
  indexDigest,
  indexId,
  IndexQueryError,
  validatePackageIndex,
  type IndexContribution,
  type IndexHandle,
  type IndexScalar,
  type ModelIndexPlan,
  type PackageIndexPlan,
} from "document-model";
import type {
  IndexProviderApproval,
  IndexProviderDestination,
  IndexProviderIndexApproval,
  IndexProviderOptions,
  IndexProviderProof,
  IndexProviderSnapshot,
  IndexProviderValues,
} from "./types.js";

export class IndexProviderCapabilityError extends IndexQueryError {
  constructor(readonly requirement: string) {
    super("INDEX_CAPABILITY_MISSING");
  }
}

export function requireCapability(
  value: unknown,
  requirement: string,
): asserts value {
  if (!value) throw new IndexProviderCapabilityError(requirement);
}

export function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export function checkSignal(signal: AbortSignal) {
  if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
}

export function exact(a: unknown, b: unknown) {
  return canonicalIndexJson(a) === canonicalIndexJson(b);
}

export function approvedFor(
  approval: IndexProviderApproval,
  handle: IndexHandle,
) {
  return (
    approval.planDigest === handle.planDigest &&
    exact(approval.plan, indexId(handle))
  );
}

export function destinationKey(destination: IndexProviderDestination) {
  const { endpoint, location } = destination.adapter.capabilities;
  return indexDigest([destination.id, endpoint, location]);
}

type ProjectionExpression = NonNullable<ModelIndexPlan["expressions"]>[number];

function usesHostIdentifier(expression: ProjectionExpression): boolean {
  if (expression.kind === "operation")
    return expression.args.some(usesHostIdentifier);
  return (
    expression.kind === "reference" &&
    expression.path[0] === "header" &&
    expression.path[1] === "id"
  );
}

function transferableColumn(
  source: PackageIndexPlan["sources"][string][number],
  name: string,
) {
  if (source.kind === "model") return !usesHostIdentifier(source.columns[name]);
  if (source.kind !== "index") return false;
  const field = source.columns[name];
  if (field.part === "documentId" || field.part === "itemId") return false;
  return !source.handle.dependencies.some((dependency) =>
    dependency.paths.some((path) => path[0] === "header" && path[1] === "id"),
  );
}

export function providerLayout(handle: IndexHandle) {
  requireCapability(
    handle.source === "package" &&
      handle.kind !== "ordered" &&
      handle.scope === "global",
    "global ranked package index",
  );
  validatePackageIndex(handle);
  const { query, search } = handle;
  requireCapability(
    search &&
      query.kind === "select" &&
      !query.derived &&
      !query.joins.length &&
      !query.where &&
      !query.distinct &&
      !query.groupBy.length &&
      !query.exists.length &&
      Object.keys(handle.sources).length === 1,
    "independently ranked source projection",
  );
  const outputs =
    search.kind === "hybrid"
      ? search.channels.flatMap((channel) => channel.fields)
      : search.fields;
  const names = new Set(outputs);
  const ranking = query.select.filter((field) => names.has(field.name));
  const columns = ranking.map(({ expression }) => {
    requireCapability(
      expression.kind === "reference" &&
        expression.alias === query.from &&
        expression.path.length === 1 &&
        !expression.path[0].startsWith("$"),
      "explicit ranking columns",
    );
    return expression.path[0];
  });
  const fields = [...new Set(columns)].sort();
  requireCapability(
    handle.sources[query.from].every((source) =>
      fields.every((field) => transferableColumn(source, field)),
    ),
    "opaque source identifiers and approved model values",
  );
  const projection: PackageIndexPlan = {
    ...handle,
    query: { ...query, select: ranking },
    include: Object.fromEntries(
      ranking.map(({ name }) => [name, handle.include[name]]),
    ),
  };
  return { fields, alias: query.from, projection };
}

export function validateApproval(
  grant: IndexProviderIndexApproval,
  handle: IndexHandle,
) {
  const layout = providerLayout(handle);
  requireCapability(
    exact(layout.fields, [...grant.fields].sort()) &&
      exact(grant.sources, handle.dependencies),
    "exact source versions, dependencies and ranking fields",
  );
  return layout;
}

export function indexProviderBinding(
  options: IndexProviderOptions | undefined,
  handle: IndexHandle,
) {
  if (!options) return null;
  const grants = options.approvals.filter((grant) =>
    approvedFor(grant, handle),
  );
  if (!grants.length) return null;
  for (const grant of grants) {
    if (grant.operation === "index") validateApproval(grant, handle);
    else {
      const allowed = requestFields[handle.kind];
      requireCapability(
        allowed && grant.inputFields.every((field) => allowed.includes(field)),
        "approved search inputs",
      );
    }
  }
  return indexDigest(grants.map((grant) => indexDigest(grant)).sort());
}

export const requestFields: Readonly<
  Record<string, readonly string[] | undefined>
> = {
  text: ["text", "mode"],
  vector: ["vector", "model", "revision", "metric"],
  spatial: ["nearest", "box", "center", "radius", "intersection"],
  hybrid: ["channels", "bounded"],
};

export function projectedValues(
  fields: readonly string[],
  rows: readonly IndexContribution[],
): IndexProviderValues {
  return rows.map((row) =>
    fields.map((name) => {
      const value = row.columns[name];
      if (value === undefined || value === null) return null;
      if (
        typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value))
      )
        return value;
      return unavailable();
    }),
  );
}

export function decodeEntries(
  entries: readonly { readonly entry: string }[],
  documentId: string,
  branch: string,
) {
  return entries.map(({ entry }) => {
    const row: unknown = JSON.parse(entry);
    if (
      !row ||
      typeof row !== "object" ||
      !("documentId" in row) ||
      row.documentId !== documentId ||
      !("branch" in row) ||
      row.branch !== branch ||
      !("columns" in row) ||
      !row.columns ||
      typeof row.columns !== "object" ||
      Array.isArray(row.columns)
    )
      unavailable();
    return {
      branch,
      documentId,
      columns: row.columns as Record<string, IndexScalar>,
    };
  });
}

export function providerStatistics(records: readonly IndexProviderProof[]) {
  return indexDigest(
    records
      .filter((record) => record.checksum !== null)
      .map((record) => [record.resource, record.revision, record.checksum])
      .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
  );
}

export function verifySnapshot(
  snapshot: IndexProviderSnapshot,
  incarnation: string,
  expected: readonly IndexProviderProof[],
) {
  if (
    !incarnation ||
    snapshot.incarnation !== incarnation ||
    typeof snapshot.replica !== "string" ||
    !snapshot.replica ||
    typeof snapshot.snapshot !== "string" ||
    !snapshot.snapshot ||
    snapshot.statistics !== providerStatistics(expected) ||
    snapshot.records.length !== expected.length
  )
    unavailable();
  const proofs = new Map(
    snapshot.records.map((record) => [record.resource, record]),
  );
  if (
    proofs.size !== expected.length ||
    expected.some((record) => {
      const actual = proofs.get(record.resource);
      return (
        !actual ||
        actual.revision !== record.revision ||
        actual.checksum !== record.checksum
      );
    })
  )
    unavailable();
}

export function sameSnapshot(
  first: IndexProviderSnapshot,
  second: IndexProviderSnapshot,
) {
  return (
    first.incarnation === second.incarnation &&
    first.replica === second.replica &&
    first.snapshot === second.snapshot
  );
}
