import { indexSearchSchema, indexCutSchema } from "./signature.js";
import { z } from "zod";
import { snapshotRecord } from "../../kernel/data-properties.js";
import {
  indexId,
  type IndexField,
  type IndexHandle,
  type IndexHit,
  type IndexHitOf,
  type IndexKind,
} from "./contract.js";
import { IndexQueryError, isIndexError, type IndexError } from "./errors.js";
import {
  captureIndexOptions,
  matchesIndexQuery,
  normalizeIndexQuery,
  type NormalizedIndexQuery,
} from "./query.js";
import type { PackagePlan } from "./relations/plan.js";
import { normalizeIndexScalar } from "./values.js";

export interface IndexTransportRequest {
  readonly formatVersion: 1;
  readonly id:
    | {
        readonly documentType: string;
        readonly version: number;
        readonly name: string;
      }
    | { readonly packageName: string; readonly name: string };
  readonly planDigest: string;
  readonly kind: IndexKind;
  readonly options: Readonly<Record<string, unknown>>;
  readonly consistencyToken?: string;
}

export interface IndexTransportPage<Hit extends IndexHit = IndexHit> {
  readonly results: readonly Hit[];
  readonly coverage: "eventual" | "complete";
  readonly partial: boolean;
  readonly nextCursor?: string;
  readonly ranking?: {
    readonly guarantee: "exact" | "bounded";
    readonly fusion: "rrf-v1";
    readonly depths: readonly number[];
  };
}

function invalid(): never {
  throw new IndexQueryError("INDEX_INVALID_QUERY");
}

function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Capture the caller's options before the first await. Only the opaque proof travels. */
export function indexTransportRequest(
  handle: IndexHandle,
  input: unknown = {},
): { request: IndexTransportRequest; signal?: AbortSignal } {
  if (handle.scope !== "global") throw new IndexQueryError("INDEX_DENIED");
  const formatVersion: unknown = handle.formatVersion;
  if (formatVersion !== 1)
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  const copy = snapshotRecord(input, undefined, []);
  if (!copy.ok) invalid();
  const { signal, consistencyToken, ...raw } = copy.value;
  if (signal !== undefined && !(signal instanceof AbortSignal)) invalid();
  const options = captureIndexOptions(raw);
  normalizeIndexQuery(handle, options);
  let proof: string | undefined;
  if (consistencyToken !== undefined) {
    if (!record(consistencyToken) || consistencyToken.version !== 1) invalid();
    if (!nonempty(consistencyToken.indexBarrier)) {
      throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    }
    proof = consistencyToken.indexBarrier;
  }
  let id;
  try {
    id = indexId(handle);
  } catch {
    return invalid();
  }
  const request: IndexTransportRequest = {
    formatVersion: 1,
    id:
      id.length === 3
        ? { documentType: id[0], version: id[1], name: id[2] }
        : { packageName: id[0], name: id[1] },
    planDigest: handle.planDigest,
    kind: handle.kind,
    options,
    ...(proof !== undefined && { consistencyToken: proof }),
  };
  return { request, signal };
}

function checkIdentity(fields: IndexHandle["itemId"], value: unknown) {
  if (!fields) {
    if (value !== undefined) unavailable();
    return;
  }
  if ("codec" in fields) {
    if (!nonempty(value)) unavailable();
    normalizeIndexScalar(fields, value);
    return;
  }
  if (!Array.isArray(value) || fields.length !== value.length) unavailable();
  fields.forEach((field, i) => checkIdentity(field, value[i]));
}

function checkPayload(
  fields: Readonly<Record<string, IndexField>>,
  value: unknown,
) {
  const entries = Object.entries(fields);
  if (!entries.length) {
    if (value !== undefined) unavailable();
    return;
  }
  if (!record(value) || Object.keys(value).length !== entries.length)
    unavailable();
  for (const [name, field] of entries) {
    if (!Object.hasOwn(value, name)) unavailable();
    normalizeIndexScalar(field, value[name]);
  }
}

export function validateIndexHit(
  handle: IndexHandle,
  query: NormalizedIndexQuery,
  value: unknown,
): asserts value is IndexHit {
  const hit = snapshotRecord(
    value,
    [
      "arm",
      "key",
      "value",
      "itemId",
      "branch",
      "documentId",
      "score",
      "distance",
    ],
    [],
  );
  if (!hit.ok) unavailable();
  const { arm, key, itemId, branch, documentId, score, distance } = hit.value;
  if (!Array.isArray(key) || key.length !== handle.key.length) unavailable();
  handle.key.forEach((field, i) => {
    if (key[i] === null && field.nulls === "skip") unavailable();
    normalizeIndexScalar(field, key[i]);
  });
  if (!matchesIndexQuery(handle, { key }, query)) unavailable();
  let shape = handle.arms?.[0];
  if (handle.mode === "union") {
    if (typeof arm !== "number" || !Number.isSafeInteger(arm) || arm < 0)
      unavailable();
    shape = handle.arms?.[arm];
    if (!shape) unavailable();
  } else if (arm !== undefined) unavailable();

  const mode = shape?.mode ?? handle.mode;
  if (mode === "group" || mode === "distinct") {
    if (documentId !== undefined || branch !== undefined) unavailable();
  } else {
    if (branch !== query.branch) unavailable();
    if (mode === "folder" ? documentId !== undefined : !nonempty(documentId))
      unavailable();
  }
  checkIdentity(shape?.itemId ?? handle.itemId, itemId);
  checkPayload(handle.include, hit.value.value);
  if (handle.kind === "spatial") {
    if (
      !Number.isFinite(distance) ||
      (distance as number) < 0 ||
      score !== undefined
    )
      unavailable();
  } else if (handle.kind !== "ordered") {
    if (!Number.isFinite(score) || distance !== undefined) unavailable();
  } else if (score !== undefined || distance !== undefined) unavailable();
}

export function decodeIndexRanking(
  handle: IndexHandle,
  query: NormalizedIndexQuery,
  value: unknown,
): IndexTransportPage["ranking"] {
  if (handle.kind !== "hybrid") {
    if (value != null) unavailable();
    return;
  }
  const plan = (handle as PackagePlan).search;
  const guarantee = query.search?.bounded === true ? "bounded" : "exact";
  if (
    !record(value) ||
    value.guarantee !== guarantee ||
    value.fusion !== "rrf-v1" ||
    !Array.isArray(value.depths) ||
    plan?.kind !== "hybrid" ||
    value.depths.length !== plan.channels.length ||
    !value.depths.every(
      (depth, i) =>
        Number.isSafeInteger(depth) &&
        depth >= 0 &&
        depth <= plan.channels[i].budget,
    )
  )
    unavailable();
  return { guarantee, fusion: "rrf-v1", depths: value.depths };
}

export function decodeIndexPage<H extends IndexHandle>(
  handle: H,
  request: Pick<IndexTransportRequest, "options">,
  page: unknown,
): IndexTransportPage<IndexHitOf<H>> {
  const query = normalizeIndexQuery(handle, request.options);
  if (
    !record(page) ||
    !Array.isArray(page.results) ||
    page.coverage !== query.consistency ||
    typeof page.partial !== "boolean" ||
    !Object.hasOwn(page, "nextCursor") ||
    !(page.nextCursor === null || nonempty(page.nextCursor)) ||
    (page.nextCursor !== null &&
      (page.results.length === 0 || page.nextCursor === query.cursor)) ||
    (request.options.limit !== undefined && page.results.length > query.limit)
  )
    unavailable();
  if (page.partial && query.failOnProjectionError)
    throw new IndexQueryError("INDEX_INCOMPLETE");
  const ranking = decodeIndexRanking(handle, query, page.ranking);
  try {
    for (const hit of page.results) validateIndexHit(handle, query, hit);
  } catch {
    return unavailable();
  }
  return {
    results: page.results,
    coverage: query.consistency,
    partial: page.partial,
    ...(page.nextCursor !== null && { nextCursor: page.nextCursor }),
    ...(ranking && { ranking }),
  };
}

export interface IndexTransportIssue {
  readonly message: string;
  readonly path?: readonly (string | number)[];
  readonly extensions: Omit<IndexError, "message">;
}

const responsePath = z
  .array(
    z.union([
      z.string().regex(/^[_A-Za-z][_0-9A-Za-z]*$/),
      z.int().nonnegative(),
    ]),
  )
  .nonempty()
  .optional();

export function indexTransportIssue(
  value: unknown,
): IndexTransportIssue | undefined {
  if (!record(value) || !record(value.extensions)) return;
  const { code, retryable, repair } = value.extensions;
  const error = { message: value.message, code, retryable, repair };
  if (!isIndexError(error)) return;
  const path = responsePath.safeParse(value.path);
  if (!path.success) return;
  const safe = new IndexQueryError(error.code, error.repair === "checkOutcome");
  return {
    message: safe.message,
    extensions: {
      code: safe.code,
      retryable: safe.retryable,
      repair: safe.repair,
    },
    ...(path.data && { path: path.data }),
  };
}

/** Keep the ordered GraphQL errors without attaching the request or raw response. */
export function indexTransportError(issues: unknown, mayHaveWritten = false) {
  if (!Array.isArray(issues) || !issues.length) return;
  const checked = Array.from(issues, indexTransportIssue);
  if (
    !checked.some(Boolean) &&
    !issues.some(
      (issue: unknown) =>
        record(issue) &&
        record(issue.extensions) &&
        typeof issue.extensions.code === "string" &&
        issue.extensions.code.startsWith("INDEX_"),
    )
  )
    return;
  const uncertain =
    mayHaveWritten ||
    checked.some((error) => error?.extensions.repair === "checkOutcome");
  const unavailable = new IndexQueryError("INDEX_UNAVAILABLE", uncertain);
  const errors: IndexTransportIssue[] = checked.map((issue) => {
    if (issue && !uncertain) return issue;
    const failure = issue
      ? new IndexQueryError(issue.extensions.code, true)
      : unavailable;
    const { message, ...extensions } = failure.toJSON();
    return { message, extensions, ...(issue?.path && { path: issue.path }) };
  });
  const first = errors[0];
  const failure = checked.includes(undefined)
    ? unavailable
    : new IndexQueryError(first.extensions.code, uncertain);
  return Object.assign(failure, {
    errors,
    ...(first.path && { path: first.path }),
  });
}

const coverage = z.enum(["eventual", "complete"]);
const kind = z.enum(["ordered", "text", "spatial", "vector", "hybrid"]);
const positive = z.int().positive();
const scalar = z.union([z.number(), z.boolean(), z.string(), z.null()]);
const field = z.object({
  type: z.string(),
  codec: z.string(),
  nullable: z.boolean(),
  enumValues: z.array(z.string()).optional(),
  enumOrder: z.array(z.string()).optional(),
  scale: z.int().nonnegative().optional(),
  precision: positive.optional(),
});
const itemId = z.union([field, z.array(field).nonempty()]).optional();
const order = z.array(
  field.extend({
    name: z.string().optional(),
    direction: z.enum(["asc", "desc"]),
    nulls: z.enum(["skip", "first", "last"]),
  }),
);
const signature = z.object({
  search: indexSearchSchema.optional(),
  cut: indexCutSchema.optional(),
  kind,
  mode: z.enum([
    "document",
    "item",
    "set",
    "row",
    "group",
    "distinct",
    "union",
  ]),
  key: order,
  include: z.record(z.string(), field),
  itemId,
  parameters: z
    .record(
      z.string(),
      field.extend({
        required: z.boolean(),
        maxItems: positive.optional(),
        default: z.union([scalar, z.array(scalar)]).optional(),
      }),
    )
    .optional(),
  access: z
    .object({
      scope: z.literal("drive").optional(),
      require: z.literal("read").optional(),
      traversal: z.enum(["direct", "descendants"]).optional(),
      sources: z
        .record(
          z.string(),
          z.object({ drive: z.string(), folder: z.string().optional() }),
        )
        .optional(),
    })
    .optional(),
  arms: z
    .array(
      z.object({
        mode: z.enum(["row", "group", "distinct", "folder"]),
        itemId,
      }),
    )
    .optional(),
});

const capabilities = {
  defaults: z.object({
    branch: z.literal("main"),
    consistency: coverage,
    failOnProjectionError: z.boolean(),
    limit: positive,
  }),
  limits: z.object({
    defaultPageSize: positive,
    maxPageSize: positive,
    maxTimeoutMs: positive,
    maxQueryBytes: positive,
    snapshotLifetimeMs: z.int().nonnegative(),
    maxCursors: positive,
    maxPinnedSnapshots: z.int().nonnegative(),
    maxCursorBytes: positive,
    items: positive,
    rows: positive,
    bytes: positive,
    keyBytes: positive,
    maxRows: positive,
    maxGroups: positive,
    maxCombinations: positive,
  }),
  modes: z.object({
    consistency: z.array(coverage),
    kinds: z.array(kind),
    snapshot: z.boolean(),
    subscribe: z.boolean(),
    isolatedSelectors: z.boolean(),
    textEmbeddings: z.array(z.int().nonnegative()).optional(),
  }),
};

const catalog = z.object({
  formatVersion: z.literal(1),
  kind: z.literal("powerhouse.index-catalog"),
  entries: z.array(
    z.object({
      ...capabilities,
      id: z.union([
        z.tuple([z.string(), positive, z.string()]),
        z.tuple([z.string(), z.string()]),
      ]),
      signature,
      externalProcessing: z.array(z.string()),
      disclosures: z
        .array(
          z.object({
            name: z.string(),
            destination: z.string(),
            purpose: z.string(),
            inputFields: z.array(z.string()),
          }),
        )
        .optional(),
    }),
  ),
});

const explanation = z.object({
  ...capabilities,
  formatVersion: z.literal(1),
  kind: z.literal("powerhouse.index-explanation"),
  binding: z.literal("matched"),
  order,
  steps: z.array(z.string()),
  failure: z
    .union([
      z.object({
        code: z.enum(["PH-DM-INDEX-IDENTITY", "PH-DM-INDEX-INPUT"]),
        repair: z.literal("correctInput"),
      }),
      z.object({
        code: z.enum(["PH-DM-INDEX-SELECTOR", "PH-DM-INDEX-EXPRESSION"]),
        repair: z.literal("reviewProjection"),
      }),
      z.object({
        code: z.literal("PH-DM-INDEX-LIMIT"),
        repair: z.literal("checkLimits"),
      }),
    ])
    .nullish(),
});

export function decodeIndexCatalog(value: unknown) {
  const parsed = catalog.safeParse(value);
  if (!parsed.success) unavailable();
  for (const entry of parsed.data.entries) {
    const { search, kind } = entry.signature;
    if ((search?.kind ?? "ordered") !== kind) unavailable();
    const slots = entry.modes.textEmbeddings ?? [];
    if (slots.length) {
      const channels = search?.kind === "hybrid" ? search.channels : [search];
      if (
        new Set(slots).size !== slots.length ||
        slots.some((i) => channels[i]?.kind !== "vector")
      )
        unavailable();
    }
  }
  return parsed.data;
}

export function decodeIndexExplanation(value: unknown, probe: boolean) {
  const parsed = explanation.safeParse(value);
  if (!parsed.success || (parsed.data.failure !== undefined) !== probe)
    unavailable();
  return parsed.data;
}
