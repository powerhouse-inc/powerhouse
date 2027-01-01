import { normalizeHistoryCut } from "./history/cut.js";
import type { HistoryCut } from "./history/contract.js";
import type {
  IndexArgsOf,
  IndexHandle,
  IndexHit,
  IndexKeyOf,
  IndexKeyField,
  IndexScalar,
} from "./contract.js";
import { snapshotArray, snapshotRecord } from "../../kernel/data-properties.js";
import { canonicalJson } from "../../kernel/primitives.js";
import { IndexQueryError } from "./errors.js";
import { compareIndexValues, normalizeIndexScalar } from "./values.js";
import { validateIndexSearch } from "./relations/search.js";

export type IndexRange<T> =
  | (({ gt: T; gte?: never } | { gte: T; gt?: never }) &
      ({ lt?: T; lte?: never } | { lte: T; lt?: never }))
  | (({ lt: T; lte?: never } | { lte: T; lt?: never }) & {
      gt?: never;
      gte?: never;
    });

type IndexPrefixes<
  Key extends readonly IndexScalar[],
  P extends readonly IndexScalar[] = readonly [],
> = Key extends readonly [
  infer Head extends IndexScalar,
  ...infer Tail extends IndexScalar[],
]
  ?
      | ({ eq?: never; range?: IndexRange<Head> } & (P extends readonly []
          ? { prefix?: P }
          : { prefix: P }))
      | IndexPrefixes<Tail, readonly [...P, Head]>
  : { eq?: never; prefix: P; range?: never };

type IndexBounds<Key extends readonly IndexScalar[]> =
  number extends Key["length"]
    ? { eq?: Key; prefix?: Key; range?: IndexRange<IndexScalar> }
    :
        | { eq: Key; prefix?: never; range?: never }
        | IndexPrefixes<Key>
        | { eq?: never; prefix?: never; range?: never };

export interface IndexRequest {
  readonly branch?: string;
  readonly limit?: number;
  readonly cursor?: string;
  readonly direction?: "asc" | "desc";
  readonly consistency?: "eventual" | "complete";
  readonly snapshot?: boolean;
  readonly failOnProjectionError?: boolean;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export type IndexOptions<H extends IndexHandle> = IndexRequest &
  IndexArgsOf<H> &
  ("search" extends keyof IndexArgsOf<H>
    ? { eq?: never; prefix?: never; range?: never }
    : IndexBounds<IndexKeyOf<H>>);

export interface NormalizedIndexQuery {
  readonly branch: string;
  readonly consistency: "eventual" | "complete";
  readonly failOnProjectionError: boolean;
  readonly direction: "asc" | "desc";
  readonly snapshot: boolean;
  readonly prefix: readonly IndexScalar[];
  readonly range?: IndexRange<IndexScalar>;
  readonly limit: number;
  readonly cursor?: string;
  readonly timeoutMs: number;
  readonly params: Readonly<
    Record<string, IndexScalar | readonly IndexScalar[]>
  >;
  readonly containers: Readonly<Record<string, string>>;
  readonly cut?: HistoryCut;
  readonly search?: Readonly<Record<string, unknown>>;
}

export interface IndexQueryLimits {
  readonly defaultPageSize: number;
  readonly maxPageSize: number;
  readonly maxTimeoutMs: number;
  /** Canonical UTF-8 filter, argument, container, branch and history data. */
  readonly maxQueryBytes: number;
  readonly snapshotLifetimeMs: number;
  /** Retained continuations, distinct pinned cuts and accounted bytes per reader and plan. */
  readonly maxCursors: number;
  readonly maxPinnedSnapshots: number;
  readonly maxCursorBytes: number;
}
export interface IndexLimits extends IndexQueryLimits {
  readonly items: number;
  readonly rows: number;
  readonly bytes: number;
  readonly keyBytes: number;
  readonly maxRows: number;
  readonly maxGroups: number;
  readonly maxCombinations: number;
}
export const defaultIndexLimits: IndexLimits = Object.freeze({
  items: 100_000,
  rows: 10_000,
  bytes: 1024 * 1024,
  keyBytes: 64 * 1024,
  maxRows: 1_000_000,
  maxGroups: 100_000,
  maxCombinations: 1_000_000,
  defaultPageSize: 25,
  maxPageSize: 1000,
  maxTimeoutMs: 30000,
  maxQueryBytes: 65536,
  snapshotLifetimeMs: 60000,
  maxCursors: 4096,
  maxPinnedSnapshots: 32,
  maxCursorBytes: 64 * 1024 * 1024,
});

/** Hosts and plans may tighten the shared ceilings. A smaller page cap also lowers its default. */
export function effectiveIndexLimits(
  handle: Pick<IndexHandle, "limits">,
  host: Partial<IndexLimits> = {},
): IndexLimits {
  const caps = { ...defaultIndexLimits };
  for (const key of Object.keys(caps) as (keyof IndexLimits)[]) {
    const minimum =
      key === "maxPinnedSnapshots" || key === "snapshotLifetimeMs" ? 0 : 1;
    const declared = handle.limits?.[key] ?? caps[key];
    const offered = host[key] ?? caps[key];
    for (const value of [declared, offered]) {
      if (!Number.isSafeInteger(value) || value < minimum)
        throw new IndexQueryError("INDEX_LIMIT");
    }
    caps[key] = Math.min(caps[key], declared, offered);
  }
  caps.defaultPageSize = Math.min(caps.defaultPageSize, caps.maxPageSize);
  if (!caps.maxPinnedSnapshots || !caps.snapshotLifetimeMs) {
    caps.maxPinnedSnapshots = 0;
    caps.snapshotLifetimeMs = 0;
  }
  return Object.freeze(caps);
}

function invalid(): never {
  throw new IndexQueryError("INDEX_INVALID_QUERY");
}

function integer(value: unknown, ceiling: number): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > ceiling
  )
    invalid();
  return value;
}
function name(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0"))
    invalid();
  return value;
}
function valueRecord(
  value: unknown,
  keys?: readonly string[],
): Readonly<Record<string, unknown>> {
  const input = snapshotRecord(value, keys, []);
  if (!input.ok) invalid();
  return input.value;
}
function presentFields(record: Readonly<Record<string, unknown>>) {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined),
  );
}

export function captureIndexOptions(
  value: unknown,
): Readonly<Record<string, unknown>> {
  try {
    const { signal, ...raw } = valueRecord(value);
    if (signal !== undefined && !(signal instanceof AbortSignal)) invalid();
    const options = presentFields(raw);
    for (const nested of ["range", "params", "search"]) {
      if (Object.hasOwn(options, nested))
        options[nested] = presentFields(valueRecord(options[nested]));
    }
    return valueRecord(JSON.parse(canonicalJson(options)));
  } catch {
    return invalid();
  }
}

function members(value: unknown): readonly unknown[] {
  const result = snapshotArray(value, []);
  if (!result.ok) invalid();
  return result.value;
}
function bound(component: IndexKeyField, value: unknown): IndexScalar {
  if (value === null && component.nulls === "skip") invalid();
  return normalizeIndexScalar(component, value);
}
function normalizeRange(
  field: IndexKeyField | undefined,
  value: unknown,
): IndexRange<IndexScalar> {
  const input = valueRecord(value, ["gt", "gte", "lt", "lte"]);
  if (
    !field ||
    !Object.keys(input).length ||
    ("gt" in input && "gte" in input) ||
    ("lt" in input && "lte" in input)
  )
    invalid();
  const upper =
    "lt" in input
      ? { lt: bound(field, input.lt) }
      : "lte" in input
        ? { lte: bound(field, input.lte) }
        : undefined;
  if ("gt" in input) return { ...upper, gt: bound(field, input.gt) };
  if ("gte" in input) return { ...upper, gte: bound(field, input.gte) };
  return upper ?? invalid();
}
export function normalizeIndexParameters(
  handle: IndexHandle,
  input: unknown,
): NormalizedIndexQuery["params"] {
  const declared = handle.parameters ?? {};
  const params = valueRecord(
    input === undefined ? {} : input,
    Object.keys(declared),
  );
  return Object.fromEntries(
    Object.entries(declared).map(
      ([key, field]): [string, IndexScalar | readonly IndexScalar[]] => {
        const value =
          Object.hasOwn(params, key) && params[key] !== undefined
            ? params[key]
            : field.default;
        if (value === undefined || value === null) {
          if (field.required) invalid();
          return [key, null];
        }
        if (field.maxItems !== undefined) {
          const values = members(value);
          if (values.length > field.maxItems) invalid();
          return [key, values.map((v) => normalizeIndexScalar(field, v))];
        }
        return [key, normalizeIndexScalar(field, value)];
      },
    ),
  );
}

const pageControls = [
  "limit",
  "direction",
  "consistency",
  "snapshot",
  "cursor",
  "timeoutMs",
  "failOnProjectionError",
];
const utf8 = new TextEncoder();
const cursorByteLimit = 256;

export function normalizeIndexQuery(
  handle: IndexHandle,
  request: unknown = {},
  host: Partial<IndexLimits> = defaultIndexLimits,
): NormalizedIndexQuery {
  try {
    const limits = effectiveIndexLimits(handle, host);
    const containerSlots: string[] =
      handle.access?.scope === "drive" ? ["driveId"] : [];
    const folders: string[] =
      handle.access?.scope === "drive" ? ["folderId"] : [];
    for (const source of Object.values(handle.access?.sources ?? {})) {
      containerSlots.push(source.drive);
      if (source.folder) folders.push(source.folder);
    }
    const keys = ["cut", "branch", "params", ...containerSlots, ...folders];
    if (handle.kind === "ordered") keys.push("eq", "prefix", "range");
    else keys.push("search");
    const input = valueRecord(captureIndexOptions(request), [
      ...keys,
      ...pageControls,
    ]);
    const data = Object.fromEntries(
      keys.filter((k) => Object.hasOwn(input, k)).map((k) => [k, input[k]]),
    );
    if (utf8.encode(canonicalJson(data)).length > limits.maxQueryBytes)
      throw new IndexQueryError("INDEX_LIMIT");
    if (
      "cursor" in input &&
      utf8.encode(name(input.cursor)).length > cursorByteLimit
    )
      invalid();
    const containers = Object.fromEntries(
      [
        ...containerSlots,
        ...folders.filter((k) => Object.hasOwn(input, k)),
      ].map((k) => [k, name(input[k])]),
    );
    const { direction = "asc", snapshot = false } = input;
    if (
      typeof snapshot !== "boolean" ||
      (direction !== "asc" && direction !== "desc")
    )
      invalid();
    if (snapshot && !limits.maxPinnedSnapshots)
      throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    const complete =
      snapshot ||
      handle.requiresComplete ||
      handle.requiresStrict ||
      handle.mode === "group" ||
      handle.kind !== "ordered";
    const {
      consistency = complete ? "complete" : "eventual",
      failOnProjectionError = Boolean(complete),
    } = input;
    if (
      (consistency !== "complete" && consistency !== "eventual") ||
      (complete && consistency !== "complete") ||
      typeof failOnProjectionError !== "boolean"
    )
      invalid();
    if ((snapshot || handle.requiresStrict) && !failOnProjectionError)
      invalid();
    if ("eq" in input && ("prefix" in input || "range" in input)) invalid();
    const segments =
      "eq" in input
        ? members(input.eq)
        : "prefix" in input
          ? members(input.prefix)
          : [];
    if (
      segments.length > handle.key.length ||
      ("eq" in input && segments.length !== handle.key.length)
    )
      invalid();
    const prefix = segments.map((v, i) => bound(handle.key[i], v));
    const range =
      "range" in input
        ? normalizeRange(handle.key[prefix.length], input.range)
        : undefined;
    const {
      limit = limits.defaultPageSize,
      timeoutMs = limits.maxTimeoutMs,
      branch = "main",
    } = input;
    const cut = normalizeHistoryCut(handle, input.cut);
    const result: NormalizedIndexQuery = {
      ...(cut && { cut }),
      branch: name(branch),
      consistency,
      failOnProjectionError,
      direction,
      snapshot,
      prefix,
      ...(range && { range }),
      containers,
      limit: integer(limit, limits.maxPageSize),
      timeoutMs: integer(timeoutMs, limits.maxTimeoutMs),
      params: normalizeIndexParameters(handle, input.params),
      ...("cursor" in input && { cursor: name(input.cursor) }),
      ...(handle.kind !== "ordered" && { search: valueRecord(input.search) }),
    };
    if (handle.kind !== "ordered")
      validateIndexSearch(handle, result.search, "request");
    return result;
  } catch (error) {
    if (error instanceof IndexQueryError) throw error;
    return invalid();
  }
}

export function matchesIndexQuery(
  handle: IndexHandle,
  hit: IndexHit,
  q: NormalizedIndexQuery,
): boolean {
  if (
    q.prefix.some(
      (value, i) => compareIndexValues(handle.key[i], hit.key[i], value) !== 0,
    )
  )
    return false;
  if (!q.range) return true;
  const i = q.prefix.length;
  const compare = (value: IndexScalar) =>
    compareIndexValues(handle.key[i], hit.key[i], value);
  const { gt, gte, lt, lte } = q.range;
  return (
    (gt === undefined || compare(gt) > 0) &&
    (gte === undefined || compare(gte) >= 0) &&
    (lt === undefined || compare(lt) < 0) &&
    (lte === undefined || compare(lte) <= 0)
  );
}
