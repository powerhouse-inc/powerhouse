import {
  canonicalIndexJson,
  defaultIndexLimits,
  indexDigest,
  indexId,
  type IndexId,
  IndexQueryError,
  ModelIndexError,
  type IndexContribution,
  type IndexHandle,
  type NormalizedIndexQuery,
  type PackagePlan,
} from "document-model";
import type { IndexVisibility } from "./access.js";
import type { IndexPage } from "./types.js";
import { isRecord } from "./records.js";

type Embedding = readonly number[] | Float32Array | Float64Array;

/** Trusted, deterministic, in-process encoder. Never transmit, log or retain text. */
export interface IndexEmbeddingProvider {
  readonly plan: IndexId;
  readonly planDigest: string;
  readonly model: string;
  readonly revision: string;
  readonly dimensions: number;
  embed(text: string, signal: AbortSignal): Embedding | Promise<Embedding>;
}

function channels(handle: IndexHandle) {
  const plan = (handle as PackagePlan).search;
  return !plan ? [] : plan.kind === "hybrid" ? plan.channels : [plan];
}

export function bindEmbeddings(
  handle: IndexHandle,
  providers: readonly IndexEmbeddingProvider[] = [],
) {
  const encoders = new Map<number, IndexEmbeddingProvider["embed"]>();
  for (const provider of providers) {
    if (
      provider.planDigest !== handle.planDigest ||
      canonicalIndexJson(provider.plan) !== canonicalIndexJson(indexId(handle))
    )
      continue;
    const before = encoders.size;
    for (const [i, channel] of channels(handle).entries()) {
      if (
        channel.kind !== "vector" ||
        provider.model !== channel.model ||
        provider.revision !== channel.revision ||
        provider.dimensions !== channel.dimensions
      )
        continue;
      if (encoders.has(i) || typeof provider.embed !== "function")
        throw new ModelIndexError(
          "INPUT",
          "Register one local text encoder per vector channel.",
          ["embeddings", i],
        );
      encoders.set(i, provider.embed.bind(provider));
    }
    if (encoders.size === before)
      throw new ModelIndexError(
        "INPUT",
        "Match the declared vector model, revision and dimensions.",
        ["embeddings"],
      );
  }
  return encoders;
}

function requests(handle: IndexHandle, query: NormalizedIndexQuery) {
  const search = query.search;
  if (!search || (handle.kind !== "vector" && handle.kind !== "hybrid"))
    return [];
  const inputs =
    handle.kind === "hybrid" && Array.isArray(search.channels)
      ? search.channels
      : [search];
  return channels(handle).flatMap((channel, i) => {
    const input: unknown = inputs[i];
    if (
      channel.kind !== "vector" ||
      !isRecord(input) ||
      typeof input.text !== "string"
    )
      return [];
    return [{ i, dimensions: channel.dimensions, text: input.text }];
  });
}

// Text encoders are a live host capability. They can be withdrawn while the
// plan and its projected vectors remain available to direct vector queries.
function currentEncoder(visibility: IndexVisibility, channel: number) {
  const { context, plan } = visibility;
  const installed = context.store.resolve(plan.id);
  if (
    installed.binding !== plan.binding ||
    installed.blocked ||
    installed.policyRevision !== context.store.policy.revision
  )
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const embed = installed.embeddings?.get(channel);
  if (!embed) throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  return embed;
}

export function requireEmbeddings(visibility: IndexVisibility) {
  if (!visibility.query.search) return;
  for (const { i } of requests(visibility.plan.handle, visibility.query))
    currentEncoder(visibility, i);
}

function copyVector(input: Embedding | undefined, dimensions: number) {
  if (
    (!Array.isArray(input) &&
      !(input instanceof Float32Array) &&
      !(input instanceof Float64Array)) ||
    input.length !== dimensions
  )
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const vector = Array.from({ length: dimensions }, (_, i) => {
    const component: unknown = input[i];
    if (typeof component !== "number" || !Number.isFinite(component))
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    return component;
  });
  if (!vector.some((x) => x !== 0))
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  return vector;
}

export async function encodeIndexText(visibility: IndexVisibility) {
  const { plan, query, signal } = visibility;
  const vectors: number[][] = [];
  const tasks = requests(plan.handle, query);
  for (const { i, dimensions, text } of tasks) {
    await visibility.requireAdmission();
    signal.throwIfAborted();
    const embed = currentEncoder(visibility, i);
    try {
      vectors.push(copyVector(await embed(text, signal), dimensions));
    } catch {
      throw new IndexQueryError(
        signal.aborted ? "INDEX_TIMEOUT" : "INDEX_UNAVAILABLE",
      );
    }
    signal.throwIfAborted();
  }
  if (tasks.length) requireEmbeddings(visibility);
  return vectors;
}

/** Replace only approved vector text slots, preserving the caller's other search inputs. */
export function embeddedIndexQuery(
  handle: IndexHandle,
  query: NormalizedIndexQuery,
  vectors: readonly (readonly number[])[] = [],
  limits = defaultIndexLimits,
): NormalizedIndexQuery {
  const tasks = requests(handle, query);
  if (tasks.length !== vectors.length)
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  if (!tasks.length || !query.search) return query;
  const search = structuredClone(query.search);
  const inputs =
    handle.kind === "hybrid" && Array.isArray(search.channels)
      ? search.channels
      : [search];
  for (const [index, task] of tasks.entries()) {
    const input: unknown = inputs[task.i];
    if (!isRecord(input)) throw new IndexQueryError("INDEX_UNAVAILABLE");
    delete input.text;
    input.vector = copyVector(vectors[index], task.dimensions);
  }
  if (
    new TextEncoder().encode(canonicalIndexJson(search)).length >
    limits.maxQueryBytes
  )
    throw new IndexQueryError("INDEX_LIMIT");
  return { ...query, search };
}

/** Only visible scoring inputs bind continuations. Source enumeration order is immaterial. */
export function indexScoringDigest(
  query: NormalizedIndexQuery,
  rows: Readonly<Record<string, readonly IndexContribution[]>>,
  ranking: IndexPage["ranking"],
) {
  if (!query.search) return;
  return indexDigest([
    query.search,
    Object.entries(rows).map(([alias, inputs]) => [
      alias,
      inputs.map((input) => canonicalIndexJson(input)).sort(),
    ]),
    ranking ?? null,
  ]);
}
