import { indexSearchText } from "../model/unicode.js";
import {
  snapshotArray,
  snapshotRecord,
} from "../../../kernel/data-properties.js";
import type { IndexHandle, IndexHit } from "../contract.js";
import { compareIndexHits, identifyIndexHit } from "../values.js";
import {
  checkKeys,
  fail,
  object,
  isList,
  readLimit,
  reject,
} from "./checks.js";
import type { Fields, PackagePlan } from "./plan.js";

import {
  searchKeys,
  type SearchPlan,
  type Channel,
  type RankedHits,
  type Ranking,
  type TextQuery,
  type VectorInput,
  type SpatialQuery,
  type Point,
  type Vector,
} from "./channels.js";

function positive(input: unknown): input is number {
  return typeof input === "number" && Number.isFinite(input) && input > 0;
}

function validateChannel(plan: Channel, fields: Fields, hybrid = false): void {
  if (!object(plan) || !["text", "spatial", "vector"].includes(plan.kind))
    fail("CAPABILITY", "Choose a supported search channel.", ["kind"]);
  checkKeys(
    plan,
    ["kind", ...searchKeys[plan.kind], ...(hybrid ? ["budget", "weight"] : [])],
    ["fields"],
  );
  if (
    !Array.isArray(plan.fields) ||
    !plan.fields.length ||
    new Set(plan.fields).size !== plan.fields.length ||
    plan.fields.some(
      (name) =>
        typeof name !== "string" ||
        !Object.hasOwn(fields, name) ||
        !(plan.kind === "text"
          ? fields[name].codec === "text-v1"
          : ["int-v1", "float-v1"].includes(fields[name].codec)),
    )
  )
    fail(
      "PATH",
      "Search fields must be distinct selected aliases of the required type.",
      ["fields"],
    );
  if (plan.kind === "text") {
    if (!Object.is(plan.analyzer, "english-v1"))
      fail("CAPABILITY", "Use the english-v1 analyzer.", ["analyzer"]);
    if (plan.weights !== undefined) {
      checkKeys(plan.weights, plan.fields, ["weights"]);
      if (Object.values(plan.weights).some((x) => !positive(x)))
        fail("INPUT", "Use finite positive field weights.", ["weights"]);
    }
  } else if (plan.kind === "spatial") {
    if (
      !Object.is(plan.system, "WGS84") ||
      !["meters", "kilometers"].includes(plan.units) ||
      !Object.is(plan.fields.length, 2)
    )
      fail(
        "CAPABILITY",
        "Use WGS84 points in longitude and latitude order, in meters or kilometers.",
        ["fields"],
      );
  } else {
    if (
      !["cosine", "euclidean", "dot"].includes(plan.metric) ||
      !["l2", "none"].includes(plan.normalization) ||
      plan.dimensions !== plan.fields.length ||
      typeof plan.model !== "string" ||
      !plan.model.trim() ||
      typeof plan.revision !== "string" ||
      !plan.revision.trim()
    )
      fail(
        "CAPABILITY",
        "Pin the vector model, revision, dimensions, normalization and metric.",
        ["fields"],
      );
  }
}

export function checkSearchPlan(plan: SearchPlan, fields: Fields): SearchPlan {
  if (plan.kind !== "hybrid") {
    validateChannel(plan, fields);
    return plan;
  }
  checkKeys(plan, ["kind", ...searchKeys.hybrid], ["search"]);
  if (
    !isList(plan.channels) ||
    plan.channels.length < 2 ||
    !Object.is(plan.fusion, "rrf-v1") ||
    !positive(plan.constant) ||
    (plan.ranking !== undefined && !["exact", "bounded"].includes(plan.ranking))
  )
    fail(
      "CAPABILITY",
      "Use at least two weighted channels and reciprocal rank fusion.",
      ["channels"],
    );
  for (const [i, channel] of plan.channels.entries()) {
    validateChannel(channel, fields, true);
    if (!positive(channel.weight))
      fail("INPUT", "Use finite positive fusion weights.", [
        "channels",
        i,
        "weight",
      ]);
    readLimit(channel.budget, ["channels", i, "budget"]);
  }
  return { ...plan, ranking: plan.ranking ?? "exact" };
}

function keys(
  query: unknown,
  allowed: readonly string[],
): asserts query is Record<string, unknown> {
  if (!snapshotRecord(query, allowed, []).ok) reject("INDEX_INVALID_QUERY");
}

function point(value: unknown): value is Point {
  return (
    isList(value) &&
    value.length === 2 &&
    value.every(
      (v): v is number => typeof v === "number" && Number.isFinite(v),
    ) &&
    Math.abs(value[0]) <= 180 &&
    Math.abs(value[1]) <= 90
  );
}

function validateRequest(
  plan: SearchPlan,
  request: unknown,
  execution: boolean,
): void {
  switch (plan.kind) {
    case "text": {
      keys(request, ["mode", "text"]);
      if (
        typeof request.text !== "string" ||
        /[\uD800-\uDFFF]/u.test(request.text) ||
        typeof request.mode !== "string" ||
        !["terms", "phrase", "prefix"].includes(request.mode)
      )
        reject("INDEX_INVALID_QUERY");
      return;
    }
    case "spatial": {
      keys(request, ["nearest", "box", "center", "radius", "intersection"]);
      if (
        "radius" in request &&
        Object.keys(request).length === 2 &&
        point(request.center) &&
        typeof request.radius === "number" &&
        Number.isFinite(request.radius) &&
        request.radius >= 0
      )
        return;
      if (Object.keys(request).length !== 1) reject("INDEX_INVALID_QUERY");
      if (point(request.nearest) || point(request.intersection)) return;
      const box = request.box;
      if (
        !Array.isArray(box) ||
        box.length !== 4 ||
        !point(box.slice(0, 2)) ||
        !point(box.slice(2)) ||
        box[1] > box[3]
      )
        reject("INDEX_INVALID_QUERY");
      return;
    }
    case "vector": {
      keys(request, ["vector", "text", "model", "revision", "metric"]);
      if (
        ("model" in request && request.model !== plan.model) ||
        ("revision" in request && request.revision !== plan.revision) ||
        ("metric" in request && request.metric !== plan.metric)
      )
        reject("INDEX_INVALID_QUERY");
      if ("text" in request) {
        if (
          "vector" in request ||
          typeof request.text !== "string" ||
          !request.text.trim() ||
          /[\uD800-\uDFFF]/u.test(request.text)
        )
          reject("INDEX_INVALID_QUERY");
        if (execution) reject("INDEX_CAPABILITY_MISSING");
        return;
      }
      const v = request.vector;
      if (
        !Array.isArray(v) ||
        !snapshotArray(v, []).ok ||
        v.length !== plan.dimensions ||
        !v.every(Number.isFinite) ||
        !v.some((x) => x !== 0)
      )
        reject("INDEX_INVALID_QUERY");
      return;
    }
    case "hybrid": {
      keys(request, ["channels", "bounded"]);
      const channels = request.channels;
      if (
        !Array.isArray(channels) ||
        !snapshotArray(channels, []).ok ||
        channels.length !== plan.channels.length ||
        (plan.ranking === "bounded"
          ? request.bounded !== true
          : request.bounded !== undefined)
      )
        reject("INDEX_INVALID_QUERY");
      plan.channels.forEach((channel, i) =>
        validateRequest(channel, channels[i], execution),
      );
    }
  }
}

export function validateIndexSearch(
  handle: IndexHandle,
  query: unknown,
  phase: "request" | "execution",
): void {
  const search = (handle as PackagePlan).search;
  if (!search || search.kind !== handle.kind)
    reject("INDEX_CAPABILITY_MISSING");
  const request = snapshotRecord(query, undefined, []);
  if (!request.ok) reject("INDEX_INVALID_QUERY");
  const { externalProcessing, ...input } = request.value;
  if (
    Object.hasOwn(request.value, "externalProcessing") &&
    (typeof externalProcessing !== "string" ||
      !externalProcessing ||
      externalProcessing !== externalProcessing.trim() ||
      externalProcessing.includes("\0") ||
      externalProcessing.includes("://"))
  )
    reject("INDEX_INVALID_QUERY");
  validateRequest(search, input, phase === "execution");
}

const stopWords = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "to",
  "of",
  "in",
  "on",
  "is",
  "it",
  "for",
  "with",
  "at",
  "by",
]);
function analyze(text: string): string[] {
  const normalized = indexSearchText(text);
  return (normalized.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
    .filter((word) => !stopWords.has(word))
    .map((word) => {
      if (word.length > 4 && word.endsWith("ies"))
        return word.slice(0, -3) + "y";
      if (word.length > 4 && word.endsWith("s") && !word.endsWith("ss"))
        return word.slice(0, -1);
      return word;
    });
}

function occurrences(
  words: readonly string[],
  terms: readonly string[],
  mode: TextQuery["mode"],
): number {
  if (mode === "phrase") {
    return words.reduce(
      (score, _, i) =>
        score + Number(terms.every((term, j) => term === words[i + j])),
      0,
    );
  }
  return words.reduce(
    (score, word) =>
      score +
      Number(
        terms.some((term) =>
          mode === "prefix" ? word.startsWith(term) : term === word,
        ),
      ),
    0,
  );
}

function distance([x1, y1]: Point, [x2, y2]: Point): number {
  const rad = Math.PI / 180;
  const delta = Math.abs(x2 - x1);
  const longitude =
    delta <= 180 ? delta : 180 - Math.abs(x1) + (180 - Math.abs(x2));
  const half = (v: number) => Math.sin((v * rad) / 2) ** 2;
  const parallel =
    Math.abs(y1) === 90 || Math.abs(y2) === 90
      ? 0
      : Math.cos(y1 * rad) * Math.cos(y2 * rad) * half(longitude);
  const a = half(y2 - y1) + parallel;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, a)));
}

function inside(
  [lon, lat]: Point,
  [west, south, east, north]: readonly number[],
): boolean {
  const between = (x: number) =>
    west <= east ? west <= x && x <= east : x >= west || x <= east;
  return (
    south <= lat &&
    lat <= north &&
    (Math.abs(lat) === 90 ||
      between(lon) ||
      (Math.abs(lon) === 180 && between(-lon)))
  );
}

function normalized(
  plan: Vector,
  values: readonly number[],
): readonly number[] {
  const max = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  if (!max || !Number.isFinite(max)) reject("INDEX_EVALUATION_FAILED");
  if (plan.normalization === "none" && plan.metric !== "cosine") return values;
  const scaled = values.map((v) => v / max);
  const norm = Math.sqrt(scaled.reduce((s, x) => s + x * x, 0));
  return scaled.map((v) => v / norm);
}

function rankChannel(
  handle: IndexHandle,
  plan: Channel,
  query: unknown,
  hits: readonly IndexHit[],
): IndexHit[] {
  const ranked: IndexHit[] = [];
  const text = query as TextQuery;
  const terms = plan.kind === "text" ? analyze(text.text) : [];
  const vector =
    plan.kind === "vector"
      ? normalized(plan, (query as VectorInput).vector)
      : [];
  if (plan.kind === "text" && !terms.length) return [];
  for (const hit of hits) {
    const values = plan.fields.map((name) => hit.value?.[name]);
    if (plan.kind === "text") {
      let score = 0;
      values.forEach((value, i) => {
        if (typeof value === "string")
          score +=
            (plan.weights?.[plan.fields[i]] ?? 1) *
            occurrences(analyze(value), terms, text.mode);
      });
      if (!Number.isFinite(score)) reject("INDEX_OVERFLOW");
      if (score > 0) ranked.push(identifyIndexHit({ ...hit, score }, hit));
    } else if (plan.kind === "spatial") {
      const request = query as SpatialQuery;
      if (!point(values)) reject("INDEX_EVALUATION_FAILED");
      if ("box" in request) {
        if (inside(values, request.box))
          ranked.push(identifyIndexHit({ ...hit, distance: 0 }, hit));
        continue;
      }
      const center =
        "nearest" in request
          ? request.nearest
          : "center" in request
            ? request.center
            : request.intersection;
      const d = distance(values, center) / (plan.units === "meters" ? 1 : 1000);
      if (
        ("radius" in request && d > request.radius) ||
        ("intersection" in request && d !== 0)
      )
        continue;
      ranked.push(identifyIndexHit({ ...hit, distance: d }, hit));
    } else {
      if (!values.every(Number.isFinite)) reject("INDEX_EVALUATION_FAILED");
      const v = normalized(plan, values as number[]);
      const score =
        plan.metric === "euclidean"
          ? -v.reduce((d, x, i) => Math.hypot(d, x - vector[i]), 0)
          : v.reduce((s, x, i) => s + x * vector[i], 0);
      if (!Number.isFinite(score)) reject("INDEX_OVERFLOW");
      ranked.push(identifyIndexHit({ ...hit, score }, hit));
    }
  }
  return ranked.sort((a, b) => compareIndexHits(handle, a, b));
}

export function rankHits(
  handle: PackagePlan,
  hits: readonly IndexHit[],
  query: unknown,
): RankedHits {
  const plan = handle.search;
  if (!plan) return hits;
  if (plan.kind !== "hybrid") return rankChannel(handle, plan, query, hits);
  const requests = (query as { channels: unknown[] }).channels;
  const fused = new Map<string, IndexHit>();
  const depths: number[] = [];
  for (const [i, channel] of plan.channels.entries()) {
    const rows = rankChannel(handle, channel, requests[i], hits);
    if (plan.ranking === "exact" && rows.length > channel.budget)
      reject("INDEX_LIMIT");
    const depth = Math.min(rows.length, channel.budget);
    depths.push(depth);
    const seen = new Set<string>();
    for (let j = 0; j < depth; j++) {
      const { distance: _distance, score: _score, ...row } = rows[j];
      const id = JSON.stringify([row.branch, row.documentId, row.itemId]);
      if (seen.has(id)) continue;
      seen.add(id);
      const prior = fused.get(id);
      const score =
        (prior?.score ?? 0) + channel.weight / (plan.constant + j + 1);
      if (!Number.isFinite(score)) reject("INDEX_OVERFLOW");
      fused.set(
        id,
        identifyIndexHit({ ...(prior ?? row), score }, prior ?? rows[j]),
      );
    }
  }
  const result = [...fused.values()].sort((a, b) =>
    compareIndexHits(handle, a, b),
  );
  const ranking: Ranking = {
    fusion: plan.fusion,
    guarantee: plan.ranking ?? "exact",
    depths,
  };
  return Object.assign(result, { ranking });
}
