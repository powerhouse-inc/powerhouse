import {
  bindPackageIndex,
  sealIndexPlan,
  verifyIndexDigest,
  type IndexAccess,
  type IndexField,
  type IndexHandle,
  type IndexKind,
  type IndexOrder,
  type IndexParameter,
  type IndexScalar,
  type IndexHitOf,
  type IndexArgsOf,
} from "../contract.js";
import {
  indexFieldForDescriptor,
  orderedFields,
  validateModelField,
} from "../model/fields.js";
import {
  bindModelIndexProgram,
  ModelIndexError,
  validateModelIndex,
} from "../model/index.js";
import {
  validateIndexSelectorProgram,
  type IndexSelectorProgram,
} from "../selectors/program.js";
import { normalizeIndexScalar } from "../values.js";
import { validateIndexLimits } from "../model/limits.js";
import { compileQuery, outputFields } from "./adapter.js";
import { analyzeQuery } from "./analysis.js";
import type {
  PackageHandle,
  PackageOptions,
  ParameterMap,
  Sources,
  Statement,
  ValueDescriptor,
} from "./authoring.js";
import {
  checkedDeclaration,
  checkKeys,
  checkName,
  checkTree,
  fail,
  fieldOf,
  isList,
  object,
  readLimit,
  same,
} from "./checks.js";
import type {
  Fields,
  FieldTable,
  Grain,
  Measure,
  PackagePlan,
  Parameters,
  QueryPlan,
  Relations,
  SourceModule,
} from "./plan.js";
import { checkSearchPlan } from "./search.js";
import {
  searchKeys,
  type SearchDeclaration,
  type SearchPlan,
} from "./channels.js";
import { bindSources, dependencies, sourceTables } from "./sources.js";

type Measures = Readonly<Record<string, Measure>>;
type Results = Readonly<Record<string, ValueDescriptor>>;
type Order = readonly ("asc" | "desc" | IndexOrder)[];
interface Input {
  readonly name: string;
  readonly kind: IndexKind;
  readonly sources: Relations;
  readonly parameters: Parameters;
  readonly query: QueryPlan;
  readonly key: readonly string[];
  readonly order?: Order;
  readonly access?: IndexAccess;
  readonly result: Fields;
  readonly measures: Measures;
  readonly grain?: Grain;
  readonly cardinality: Readonly<Record<string, "one">>;
  readonly execution: "query" | "materialized";
  readonly limits?: Readonly<Record<string, number>>;
  readonly search?: SearchPlan;
}

function resolveDescriptor(value: unknown, tables: FieldTable): IndexField {
  const field = indexFieldForDescriptor(value);
  if (field.codec !== "enum-v1") return field;
  const matches = Object.values(tables)
    .flatMap((t) => Object.values(t))
    .filter(
      (f) =>
        f.type.endsWith("/" + field.type) &&
        same(f.enumValues, field.enumValues),
    );
  const domains = new Set(matches.map((f) => f.type));
  // The descriptor names a domain. Each use takes its comparison order
  // from the bound column, which can differ even within a single source.
  return domains.size === 1 ? { ...field, type: matches[0].type } : field;
}

function parameterFields(params: ParameterMap, tables: FieldTable): Parameters {
  return Object.fromEntries(
    Object.entries(params).map(([name, value]) => {
      const path = ["parameters", name];
      checkName(name, path);
      if (!object(value))
        fail("INPUT", "Use a scalar, enum or bounded list descriptor.", path);
      const list = "list" in value;
      if (list)
        checkKeys(value, ["list", "maxItems", "defaultValue"], path, "INPUT");
      const descriptor = list ? value.list : value;
      const field = resolveDescriptor(descriptor, tables);
      const initial =
        descriptor.kind === "enum"
          ? undefined
          : descriptor.presentation.default;
      if (list && initial?.present)
        fail(
          "INPUT",
          "Set a list default on defaultValue, not the element descriptor.",
          path,
        );
      const param: IndexParameter = {
        ...field,
        required: !field.nullable,
        ...(list && {
          maxItems: readLimit(value.maxItems, [...path, "maxItems"]),
        }),
        ...(list &&
          value.defaultValue !== undefined && { default: value.defaultValue }),
        ...(initial?.present && { default: initial.value as IndexScalar }),
      };
      return [name, param];
    }),
  );
}

function validateParameters(params: Parameters): void {
  if (!object(params))
    fail("INPUT", "Expected parameter descriptors.", ["parameters"]);
  for (const [name, p] of Object.entries(params)) {
    const path = ["parameters", name];
    checkName(name, path);
    const { default: initial, maxItems, required, ...field } = p;
    validateModelField(field, path);
    if (required !== !field.nullable)
      fail("INPUT", "Required parameter must be non-null.", path);
    if (maxItems !== undefined) readLimit(maxItems, [...path, "maxItems"]);
    if (initial !== undefined) {
      const values = maxItems === undefined ? [initial] : initial;
      if (!Array.isArray(values) || values.length > (maxItems ?? 1))
        fail("INPUT", "Invalid parameter default.", path);
      try {
        for (const value of values) normalizeIndexScalar(field, value);
      } catch {
        fail("INPUT", "Invalid parameter default.", path);
      }
    }
  }
}

function accessRules(
  access: IndexAccess | undefined,
  sources: Relations,
): IndexAccess | undefined {
  if (access === undefined) return;
  checkKeys(
    access,
    ["scope", "require", "traversal", "audience", "sources"],
    ["access"],
    "ACCESS",
  );
  if (
    access.audience !== undefined &&
    (typeof access.audience !== "string" ||
      !access.audience.trim() ||
      access.audience !== access.audience.trim())
  )
    fail("ACCESS", "Use a nonempty audience name.", ["access", "audience"]);
  if (access.scope === undefined) {
    if (!access.audience || Object.keys(access).length !== 1)
      fail(
        "ACCESS",
        "A container binding needs scope drive and require read.",
        ["access"],
      );
    return access;
  }
  if (
    access.scope !== "drive" ||
    access.require !== "read" ||
    (access.traversal !== undefined &&
      access.traversal !== "direct" &&
      access.traversal !== "descendants")
  )
    fail(
      "ACCESS",
      "Use a readable drive with direct or descendants traversal.",
      ["access"],
    );
  if (access.sources !== undefined) {
    checkKeys(
      access.sources,
      Object.keys(sources),
      ["access", "sources"],
      "ACCESS",
    );
    const reserved = new Set([
      "driveId",
      "folderId",
      "branch",
      "eq",
      "prefix",
      "range",
      "params",
      "search",
      "limit",
      "cursor",
      "snapshot",
      "consistency",
      "direction",
      "timeoutMs",
      "signal",
      "failOnProjectionError",
      "consistencyToken",
      "cut",
    ]);
    const roles = new Map<string, string>();
    for (const [alias, slot] of Object.entries(access.sources)) {
      const path = ["access", "sources", alias];
      checkKeys(slot, ["drive", "folder"], path, "ACCESS");
      checkName(slot.drive, [...path, "drive"]);
      if (slot.folder !== undefined)
        checkName(slot.folder, [...path, "folder"]);
      for (const role of ["drive", "folder"] as const) {
        const name = role === "drive" ? slot.drive : slot.folder;
        if (name === undefined) continue;
        if (roles.has(name) && roles.get(name) !== role)
          fail(
            "ACCESS",
            "Container slots cannot serve as both drives and folders.",
            path,
          );
        roles.set(name, role);
      }
      if (
        reserved.has(slot.drive) ||
        (slot.folder &&
          (slot.folder === slot.drive || reserved.has(slot.folder)))
      )
        fail("ACCESS", "Use distinct, non-reserved container slots.", path);
    }
  }
  return { traversal: "direct", ...access };
}

function buildPlan(input: Input, tables: FieldTable): PackagePlan {
  const {
    name,
    kind,
    sources,
    parameters,
    query,
    key,
    order,
    result,
    measures,
    grain,
    cardinality,
    execution,
    limits,
  } = input;
  checkName(name);
  if (!Object.hasOwn(searchKeys, kind))
    fail("CAPABILITY", "Unsupported index kind.", ["kind"]);
  if (!object(measures) || !object(cardinality))
    fail("GRAIN", "Expected a measure and cardinality map.", ["measures"]);
  if (!["query", "materialized"].includes(execution))
    fail("CAPABILITY", "Use query or materialized execution.", ["execution"]);
  if (limits !== undefined)
    validateIndexLimits(limits, ["maxRows", "maxGroups", "maxCombinations"]);
  validateParameters(parameters);
  const access = accessRules(input.access, sources);
  if (!isList(key) || new Set(key).size !== key.length)
    fail("ORDER", "Declare a tuple of distinct result aliases.", ["key"]);
  const ranked = kind !== "ordered";
  if (
    (ranked && (key.length || !input.search || input.search.kind !== kind)) ||
    (!ranked && input.search)
  )
    fail(
      "INPUT",
      "Use a search mapping instead of ordered keys for ranked queries.",
      ["kind"],
    );
  const analysis = analyzeQuery(query, {
    tables,
    parameters,
    measures,
    cardinality,
    sources,
    grain,
    key,
    result,
    ranked,
  });
  const output = outputFields(query);
  const aliases = Object.keys(output);
  checkKeys(result, aliases, ["result"], "INPUT");
  for (const [alias, field] of Object.entries(result)) {
    if (!same(field, fieldOf(output[alias])))
      fail("INPUT", "An explicit descriptor must match the inferred result.", [
        "result",
        alias,
      ]);
  }
  const keyFields = key.map((name, i) => {
    if (typeof name !== "string" || !Object.hasOwn(output, name))
      fail("PATH", `Missing selected alias '${String(name)}'.`, ["key", i]);
    return output[name];
  });
  const ordered = orderedFields(keyFields, order, ["order"]).map(
    (field, i) => ({ ...field, name: key[i] }),
  );
  const include = Object.fromEntries(
    aliases
      .filter((alias) => !key.includes(alias))
      .map((alias) => {
        checkName(alias, ["query", "select", alias]);
        return [alias, output[alias]];
      }),
  );
  const search = input.search
    ? checkSearchPlan(input.search, output)
    : undefined;
  const { columns, arms } = analysis;
  if (ranked && arms.some((a) => a.mode !== "row"))
    fail("CAPABILITY", "A ranked index needs document-rooted rows.", ["query"]);
  const deps = dependencies(sources, columns, access);
  const mode =
    arms.length > 1
      ? "union"
      : arms[0].mode === "folder"
        ? "row"
        : arms[0].mode;
  const local = deps.some((dep) =>
    dep.paths.some((path) => path[0] === "state" && path[1] === "local"),
  );
  const itemId = arms.length === 1 ? arms[0].itemId : undefined;
  return sealIndexPlan({
    formatVersion: 1,
    name,
    kind,
    source: "package",
    execution,
    sources,
    parameters,
    query,
    ...analysis,
    dependencies: deps,
    scope: local ? "local" : "global",
    mode,
    key: ordered,
    include,
    measures,
    cardinality,
    result,
    ...(grain !== undefined && { grain }),
    ...(itemId && { itemId }),
    ...(access && { access }),
    ...(search && { search }),
    ...(limits && { limits }),
  });
}

type RuntimeOptions = Omit<
  Input,
  | "query"
  | "sources"
  | "parameters"
  | "result"
  | "search"
  | "measures"
  | "cardinality"
  | "execution"
> & {
  readonly query: (input: never) => unknown;
  readonly sources: Sources;
  readonly parameters?: ParameterMap;
  readonly measures?: Measures;
  readonly cardinality?: Input["cardinality"];
  readonly execution?: Input["execution"];
  readonly result?: Results;
};

export function defineIndex<
  const S extends Sources,
  Q extends Statement,
  const P extends ParameterMap = Record<never, never>,
  const K extends readonly string[] = readonly [],
  const M extends Measures = Record<never, never>,
  const A extends IndexAccess = Record<never, never>,
  const O extends Order = readonly [],
  const R extends Results = Record<never, never>,
  const D extends SearchDeclaration = SearchDeclaration,
>(
  options: PackageOptions<S, P, Q, K, M, A, O, R, D>,
): IndexHandle<
  IndexHitOf<PackageHandle<S, P, Q, K, M, A, O, R, D>>,
  IndexArgsOf<PackageHandle<S, P, Q, K, M, A, O, R, D>>
> & {
  readonly source: "package";
  readonly kind: D extends { kind: infer V } ? V : "ordered";
};
export function defineIndex(input: unknown): IndexHandle {
  return checkedDeclaration(() => compilePackage(input));
}

function compilePackage(input: unknown): IndexHandle {
  if (!object(input)) fail("SOURCE", "Declare a package index.", []);
  checkKeys(input, Object.keys(input), []);
  const kind = (input.kind === undefined ? "ordered" : input.kind) as IndexKind;
  if (typeof kind !== "string" || !Object.hasOwn(searchKeys, kind))
    fail("CAPABILITY", "Unsupported index kind.", ["kind"]);
  const allowed = [
    "name",
    "kind",
    "sources",
    "access",
    "query",
    "parameters",
    "limits",
    "result",
    "execution",
    "cardinality",
    "grain",
    "measures",
  ];
  checkKeys(input, [...allowed, ...searchKeys[kind]], []);
  for (const name of ["parameters", "result", "measures", "cardinality"]) {
    const record = input[name];
    if (record === undefined) continue;
    if (!object(record)) fail("INPUT", "Expected an index option map.", [name]);
    checkKeys(record, Object.keys(record), [name]);
  }
  const opts = input as unknown as RuntimeOptions;
  const sources = bindSources(opts.sources);
  const tables = sourceTables(sources);
  const parameters = parameterFields(opts.parameters ?? {}, tables);
  const result = Object.fromEntries(
    Object.entries(opts.result ?? {}).map(([name, descriptor]) => {
      checkName(name, ["result", name]);
      return [name, resolveDescriptor(descriptor, tables)];
    }),
  );
  const measures = opts.measures ?? {};
  const query = compileQuery(opts.query, {
    tables,
    parameters,
    measures,
    result,
  });
  const output = outputFields(query);
  for (const [name, declared] of Object.entries(result)) {
    const selected = output[name];
    if (
      declared.codec === "enum-v1" &&
      Object.hasOwn(output, name) &&
      selected.codec === "enum-v1"
    ) {
      result[name] = { ...declared, enumOrder: selected.enumOrder };
    }
  }
  const search =
    kind === "ordered"
      ? undefined
      : ({
          kind,
          ...Object.fromEntries(
            searchKeys[kind]
              .filter((k) => Object.hasOwn(input, k))
              .map((k) => [k, input[k]]),
          ),
        } as SearchPlan);
  return buildPlan(
    {
      name: opts.name,
      kind,
      query,
      sources,
      parameters,
      result,
      measures,
      key: kind === "ordered" ? opts.key : [],
      order: opts.order,
      access: opts.access,
      grain: opts.grain,
      cardinality: opts.cardinality ?? {},
      execution: opts.execution === undefined ? "query" : opts.execution,
      limits: opts.limits,
      search,
    },
    tables,
  );
}

export function validatePackageIndex(
  value: unknown,
  modules?: readonly SourceModule[],
): asserts value is PackagePlan {
  checkedDeclaration(() => validatePlan(value, modules), "SOURCE");
}

function validatePlan(value: unknown, modules?: readonly SourceModule[]): void {
  checkTree(value);
  if (!object(value) || value.source !== "package" || !verifyIndexDigest(value))
    fail("SOURCE", "Invalid package index digest.", ["planDigest"]);
  const { packageName, ...plan } = value as unknown as PackagePlan;
  if (
    packageName !== undefined &&
    (typeof packageName !== "string" ||
      !packageName ||
      packageName.trim() !== packageName)
  )
    fail("NAME", "Invalid package name.", ["packageName"]);
  const tables = sourceTables(plan.sources, modules);
  const expected = buildPlan(
    {
      ...plan,
      key: plan.key.map((k) => k.name!),
      order: plan.key.map((k) => ({
        direction: k.direction,
        nulls: k.nulls,
        ...(k.enumOrder && { enumOrder: k.enumOrder }),
      })),
    },
    tables,
  );
  if (!same(expected, plan))
    fail(
      "SOURCE",
      "The plan disagrees with its recomputed dependencies, semantics or output signature.",
      ["planDigest"],
    );
}

export function bindPackageIndexPrograms<H extends IndexHandle>(
  handle: H,
  programs: readonly IndexSelectorProgram[],
): H & PackagePlan {
  validatePackageIndex(handle);
  const available = new Map<string, IndexSelectorProgram>();
  for (const candidate of programs) {
    const program = validateIndexSelectorProgram(candidate);
    const key = JSON.stringify([
      program.id,
      program.revision,
      program.decoder,
      program.runtime,
    ]);
    const existing = available.get(key);
    if (existing && existing.artifactDigest !== program.artifactDigest)
      throw new ModelIndexError(
        "REVISION",
        "Conflicting selector artifacts for a package dependency.",
      );
    available.set(key, program);
  }
  const sources = Object.fromEntries(
    Object.entries(handle.sources).map(([alias, bindings]) => [
      alias,
      bindings.map((binding) => {
        if (binding.kind !== "index") return binding;
        const upstream = binding.handle;
        validateModelIndex(upstream);
        if (!upstream.selector) return binding;
        const { id, revision, decoder, runtime } = upstream.selector;
        const program = available.get(
          JSON.stringify([id, revision, decoder, runtime]),
        );
        if (!program)
          throw new ModelIndexError(
            "CAPABILITY",
            "Missing selector for a package dependency.",
            ["sources", alias],
          );
        return {
          ...binding,
          handle: bindModelIndexProgram(upstream, program.programDigest),
        };
      }),
    ]),
  );
  const { packageName, planDigest: _digest, ...definition } = handle;
  const plan = sealIndexPlan({
    ...definition,
    sources,
    dependencies: dependencies(sources, handle.columns, handle.access),
  });
  validatePackageIndex(plan);
  return (packageName ? bindPackageIndex(packageName, plan) : plan) as H &
    PackagePlan;
}
