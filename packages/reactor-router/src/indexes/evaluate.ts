import {
  embeddedIndexQuery,
  indexScoringDigest,
  indexFailureProbe,
} from "@powerhousedao/reactor";
import type {
  IndexFailureProbe,
  IndexPage,
  IndexPartitionInput,
  IndexPartitionRead,
  IndexProbeTarget,
} from "@powerhousedao/reactor";
import {
  canonicalIndexJson,
  compareIndexHits,
  evaluatePackageIndex,
  IndexQueryError,
  validateIndexHit,
  type IndexContribution,
  type IndexHandle,
  type IndexHit,
  type PackagePlan,
} from "document-model";
import { ownerOf, type Cut } from "./cut.js";

export type RoutedResult = {
  readonly hits: readonly IndexHit[];
  readonly partial: boolean;
  readonly ranking?: IndexPage["ranking"];
  readonly scoring?: string;
};

function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

function identity(input: IndexPartitionInput, handle: IndexHandle): string {
  const { dependency, documentId, contribution, hit } = input;
  const itemId = contribution?.itemId ?? hit?.itemId ?? null;
  const setKey =
    contribution && "setKey" in contribution
      ? contribution.setKey
      : handle.mode === "set"
        ? hit?.key
        : undefined;
  const nodeId =
    dependency.kind === "drive-folder"
      ? contribution?.columns.nodeId
      : undefined;
  return canonicalIndexJson([
    dependency.alias,
    dependency.documentType,
    dependency.version,
    documentId,
    itemId,
    setKey ?? null,
    nodeId ?? null,
  ]);
}

function validateInput(
  handle: IndexHandle,
  cut: Cut,
  input: IndexPartitionInput,
): void {
  const { documentId, hit, contribution, failure, dependency } = input;
  if (
    typeof documentId !== "string" ||
    !documentId ||
    [hit, contribution, failure].filter((value) => value !== undefined)
      .length !== 1
  )
    unavailable();
  if (failure !== undefined) {
    if (typeof failure !== "string" || !failure) unavailable();
    return;
  }
  if (handle.source === "model") {
    if (!hit || hit.documentId !== documentId) unavailable();
    validateIndexHit(handle, cut.query, hit);
    return;
  }
  if (
    !contribution ||
    contribution.documentId !== documentId ||
    contribution.branch !== cut.query.branch
  )
    unavailable();
  const permitted = (handle as PackagePlan).columns[dependency.alias];
  if (
    Object.keys(contribution.columns).some(
      (column) =>
        !permitted.includes(column) &&
        !(dependency.kind === "drive-folder" && column === "nodeId"),
    )
  )
    unavailable();
}

export function* inputsOf(
  handle: IndexHandle,
  cut: Cut,
  reads: readonly IndexPartitionRead[],
): Generator<IndexPartitionInput> {
  if (cut.request.owners.length !== reads.length) unavailable();
  const sources = new Set(
    handle.dependencies.map((dep) => canonicalIndexJson(dep)),
  );
  const seen = new Map<string, IndexPartitionInput>();
  const versions = new Map<string, number>();
  for (const [i, read] of reads.entries()) {
    if (!Array.isArray(read.inputs as unknown)) unavailable();
    for (const input of read.inputs) {
      const dep = input.dependency;
      if (!sources.has(canonicalIndexJson(dep))) unavailable();
      if (ownerOf(cut, input.documentId, dep) !== cut.request.owners[i])
        continue;
      validateInput(handle, cut, input);
      const document = canonicalIndexJson([dep.alias, input.documentId]);
      const version = versions.get(document);
      if (version !== undefined && version !== dep.version) unavailable();
      versions.set(document, dep.version);
      const id = identity(input, handle);
      const previous = seen.get(id);
      if (previous) {
        if (canonicalIndexJson(previous) !== canonicalIndexJson(input))
          unavailable();
        continue;
      }
      seen.set(id, input);
      yield input;
    }
  }
}

function compare(handle: IndexHandle, cut: Cut) {
  const direction = cut.query.direction === "asc" ? 1 : -1;
  return (left: IndexHit, right: IndexHit) =>
    direction * compareIndexHits(handle, left, right);
}

export function evaluate(
  handle: IndexHandle,
  cut: Cut,
  reads: readonly IndexPartitionRead[],
): RoutedResult {
  const vectors = reads[0]?.embeddings;
  if (
    reads.some(
      (read) =>
        canonicalIndexJson(read.embeddings ?? []) !==
        canonicalIndexJson(vectors ?? []),
    )
  )
    unavailable();
  const query = embeddedIndexQuery(
    handle,
    cut.query,
    vectors,
    cut.entry.limits,
  );
  const rows: Record<string, IndexContribution[]> = Object.fromEntries(
    handle.dependencies.map((dep) => [dep.alias, []]),
  );
  const hits: IndexHit[] = [];
  let partial = false;
  let ranking: IndexPage["ranking"];
  for (const input of inputsOf(handle, cut, reads)) {
    if (input.failure) {
      if (
        query.failOnProjectionError ||
        query.snapshot ||
        handle.requiresStrict ||
        input.required
      ) {
        throw new IndexQueryError("INDEX_INCOMPLETE");
      }
      partial = true;
    }
    if (input.hit) hits.push(input.hit);
    if (input.contribution)
      rows[input.dependency.alias].push(input.contribution);
  }
  if (handle.source === "package") {
    const computed = evaluatePackageIndex(
      handle,
      rows,
      query,
      undefined,
      cut.entry.limits,
    );
    partial ||= computed.partial === true;
    ranking = computed.ranking;
    for (const hit of computed) {
      validateIndexHit(handle, query, hit);
      hits.push(hit);
    }
  }
  hits.sort(compare(handle, cut));
  const scoring = indexScoringDigest(query, rows, ranking);
  return { hits, partial, ranking, scoring };
}

export function seek(
  handle: IndexHandle,
  cut: Cut,
  result: RoutedResult,
  last?: IndexHit,
): { hits: readonly IndexHit[]; more: boolean } {
  const order = compare(handle, cut);
  let start = 0;
  let end = result.hits.length;
  while (last && start < end) {
    const middle = start + Math.floor((end - start) / 2);
    if (order(result.hits[middle], last) <= 0) start = middle + 1;
    else end = middle;
  }
  end = start + cut.query.limit;
  return {
    hits: result.hits.slice(start, end),
    more: end < result.hits.length,
  };
}

export function failureOf(
  inputs: Iterable<IndexPartitionInput>,
  probe: IndexProbeTarget,
): IndexFailureProbe | null {
  for (const { documentId, dependency, failure: code } of inputs) {
    if (documentId !== probe.documentId || dependency.alias !== probe.alias)
      continue;
    const failure = indexFailureProbe(code);
    if (failure) return failure;
  }
  return null;
}
