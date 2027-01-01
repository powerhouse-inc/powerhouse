import {
  IndexQueryError,
  ModelIndexError,
  normalizeIndexQuery,
  normalizeIndexScalar,
  type IndexField,
  type IndexScalar,
  type PackageIndexSearch,
} from "@powerhousedao/shared/definition/internal";
import {
  canonicalJson,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import type {
  IndexInspection,
  IndexManifestPlan,
  IndexOperator,
} from "./types.js";
import { dependencyTrace } from "./trace.js";

export { indexReadSignature as indexSignature } from "@powerhousedao/shared/definition/internal";

export function describeOperators(plan: IndexManifestPlan["plan"]): {
  readonly operators: readonly IndexOperator[];
  readonly requiredCapabilities: readonly string[];
} {
  const operators = new Map<string, IndexOperator>();
  const capabilities = new Set<string>([plan.kind, plan.mode]);
  function add(name: string, version: number, timeZoneDatabase?: string) {
    const operator = {
      name,
      version,
      ...(timeZoneDatabase && { timeZoneDatabase }),
    };
    operators.set(canonicalJson(operator), operator);
    if (timeZoneDatabase) capabilities.add(timeZoneDatabase);
  }
  function collect(node: unknown) {
    if (!node || typeof node !== "object") return;
    if (
      "kind" in node &&
      node.kind === "operation" &&
      "op" in node &&
      typeof node.op === "string" &&
      "version" in node &&
      typeof node.version === "number"
    )
      add(
        node.op,
        node.version,
        "timeZoneDatabase" in node && typeof node.timeZoneDatabase === "string"
          ? node.timeZoneDatabase
          : undefined,
      );
    if (
      "kind" in node &&
      node.kind === "reference" &&
      "amount" in node &&
      node.amount &&
      typeof node.amount === "object" &&
      "version" in node.amount &&
      typeof node.amount.version === "number"
    ) {
      add("amount", node.amount.version);
      capabilities.add("amount-v" + node.amount.version);
    }
    if ("fn" in node && typeof node.fn === "string" && "distinct" in node)
      add(node.fn, 1);
    if ("codec" in node && typeof node.codec === "string")
      capabilities.add(node.codec);
    if (
      "selector" in node &&
      node.selector &&
      typeof node.selector === "object" &&
      "runtime" in node.selector &&
      typeof node.selector.runtime === "number"
    ) {
      add("selector", node.selector.runtime);
      capabilities.add("isolatedSelectors");
    }
    for (const value of Object.values(node)) collect(value);
  }
  collect(plan);
  if (plan.source === "package") {
    for (const source of Object.values(plan.sources).flat()) {
      if (source.kind === "operations") capabilities.add("operations");
      if (source.kind === "external") {
        capabilities.add("externalFacts");
        capabilities.add(`${source.adapter}@${source.adapterVersion}`);
      }
    }
    if (plan.dependencies.some((d) => d.index))
      capabilities.add("indexSources");
    if (plan.dependencies.some((d) => d.kind === "drive-folder"))
      capabilities.add("driveFolders");
    if (plan.search) {
      const search = plan.search;
      if (search.kind === "hybrid") capabilities.add(search.fusion);
      for (const channel of search.kind === "hybrid"
        ? search.channels
        : [search]) {
        capabilities.add(channel.kind);
        if (channel.kind === "text") capabilities.add(channel.analyzer);
        if (channel.kind === "vector")
          capabilities.add(`${channel.model}@${channel.revision}`);
        if (channel.kind === "spatial") capabilities.add(channel.system);
      }
    }
  }
  return {
    operators: [...operators.values()].sort(
      (a, b) => compareCodeUnits(a.name, b.name) || a.version - b.version,
    ),
    requiredCapabilities: [...capabilities].sort(compareCodeUnits),
  };
}

function sample(field: IndexField, minimal = false): IndexScalar {
  let value: IndexScalar | undefined;
  switch (field.codec) {
    case "boolean-v1":
      value = minimal;
      break;
    case "int-v1":
    case "float-v1":
      value = 1;
      break;
    case "enum-v1":
      value = minimal
        ? field.enumValues?.reduce((a, b) => (a.length <= b.length ? a : b))
        : (field.enumOrder?.[0] ?? field.enumValues?.[0]);
      break;
    case "date-v1":
    case "datetime-v1":
      value = "2000-01-01T00:00:00Z";
      break;
    case "day-v1":
      value = "2000-01-01";
      break;
    case "bigint-v1":
      value = "1";
      break;
    case "decimal-v1":
      value = field.scale ? `0.${"0".repeat(field.scale)}` : "0";
      break;
    default:
      value = minimal ? "" : "example";
  }
  return normalizeIndexScalar(field, value);
}

function searchExample(search: PackageIndexSearch, minimal: boolean): object {
  switch (search.kind) {
    case "text":
      return { text: minimal ? "" : "example", mode: "terms" };
    case "vector":
      return {
        vector: Array.from({ length: search.dimensions }, (_, i) =>
          i === 0 ? 1 : 0,
        ),
      };
    case "spatial":
      return { nearest: [0, 0] };
    case "hybrid":
      return {
        channels: search.channels.map((channel) =>
          searchExample(channel, minimal),
        ),
        ...(search.ranking === "bounded" && { bounded: true }),
      };
  }
}

function example(plan: IndexManifestPlan["plan"], minimal: boolean) {
  const params = Object.fromEntries(
    Object.entries(plan.parameters ?? {}).flatMap(([name, field]) => {
      if (!field.required || field.default !== undefined) return [];
      const value = sample(field, minimal);
      return [
        [name, field.maxItems !== undefined ? (minimal ? [] : [value]) : value],
      ];
    }),
  );
  const options = {
    ...(!minimal &&
      plan.kind === "ordered" &&
      plan.key.length > 0 &&
      (plan.key.length === 1
        ? { eq: [sample(plan.key[0])] }
        : { prefix: [sample(plan.key[0])] })),
    ...(plan.source === "package" &&
      plan.search && { search: searchExample(plan.search, minimal) }),
    ...(Object.keys(params).length && { params }),
  };
  const slots = new Set<string>();
  if (plan.access?.scope === "drive") slots.add("driveId");
  for (const source of Object.values(plan.access?.sources ?? {}))
    slots.add(source.drive);
  const requiresCut = plan.dependencies.some(
    ({ kind }) => kind === "operations" || kind === "external",
  );
  const normalized = normalizeIndexQuery(plan, {
    ...options,
    ...(requiresCut && {
      cut: {
        kind: "snapshot",
        snapshot: minimal ? "x" : "example-history-cut",
      },
    }),
    ...Object.fromEntries(
      [...slots].map((name) => [name, minimal ? "d" : "example-drive"]),
    ),
  });
  const defaults = {
    consistency: normalized.consistency,
    failOnProjectionError: normalized.failOnProjectionError,
  };
  const example = {
    ...options,
    ...(requiresCut && {
      cut: { slot: "cut", type: "HistoryCut", required: true },
    }),
    ...Object.fromEntries(
      [...slots].map((name) => [
        name,
        { slot: name, type: "DriveId", required: true },
      ]),
    ),
  };
  return { defaults, example };
}

export function exampleFor(plan: IndexManifestPlan["plan"]) {
  for (const minimal of [false, true]) {
    try {
      return example(plan, minimal);
    } catch (error) {
      if (!(error instanceof IndexQueryError && error.code === "INDEX_LIMIT"))
        throw error;
    }
  }
  throw new ModelIndexError(
    "LIMIT",
    "The smallest valid request exceeds the query byte limit.",
    ["limits", "maxQueryBytes"],
    [],
    {
      repair: "Raise maxQueryBytes or reduce the required arguments.",
    },
  );
}

function itemIdType(field: IndexField | readonly IndexField[]) {
  return "type" in field
    ? field.type
    : field.map((component) => component.type);
}

export function inspectIndex({
  plan,
  ...entry
}: IndexManifestPlan): IndexInspection {
  const {
    name,
    kind,
    planDigest,
    scope,
    key,
    include,
    mode,
    itemId,
    arms,
    dependencies,
    access = {},
    parameters = {},
    limits = {},
    formatVersion: _,
    packageName: _package,
    documentType: _type,
    version: _version,
    ...derivation
  } = plan;
  return {
    ...entry,
    name,
    kind,
    planDigest,
    scope,
    key,
    include,
    hit: {
      kind: mode,
      ...(itemId && { itemId: itemIdType(itemId) }),
      ...(arms && { arms }),
    },
    sources: dependencies,
    access,
    parameters,
    limits,
    derivation,
    trace: dependencyTrace(plan),
    ...exampleFor(plan),
  };
}
