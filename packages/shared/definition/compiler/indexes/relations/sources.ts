import type { Expression } from "kysely";
import type { ModelExpressionOutput } from "../model/authoring.js";
import {
  amountValue,
  isAmountColumn,
  projectedColumns,
  validateAmountColumn,
  type AmountPart,
  type AmountContext,
} from "./amount.js";
import type {
  IndexAccess,
  IndexContribution,
  IndexDependency,
  IndexField,
  IndexHandle,
  IndexHit,
  IndexHitOf,
  IndexIdentity,
  IndexPath,
  IndexProjection,
  IndexScalar,
  IndexSourceDocument,
} from "../contract.js";
import {
  compileModelColumns,
  evaluateModelColumn,
  projectModelIndex,
  validateModelColumn,
  validateModelIndex,
  type ModelColumnContext,
} from "../model/index.js";
import {
  historyDependency,
  historySourceFields,
  isHistoryBinding,
} from "../history/source.js";
import { encodeIndexKey } from "../values.js";
import { defaultIndexLimits, effectiveIndexLimits } from "../query.js";
import { decodeScalar, member, readPath } from "../model/input.js";
import { validateIndexAccess } from "../restrictions.js";
import { normalizeDocumentModelVersion } from "../../../../document-model/version.js";
import { ModelIndexError } from "../model/error.js";
import { visitIndexFields } from "../model/expressions.js";
import type { ModuleState, Relation, Sources } from "./authoring.js";
import {
  checkedDeclaration,
  checkKeys,
  checkName,
  compatible,
  fail,
  fieldOf,
  object,
  isList,
  reject,
  same,
} from "./checks.js";
import type {
  Contribution,
  Fields,
  FieldTable,
  HitColumn,
  PackagePlan,
  Relations,
  SourceBinding,
  SourceModule,
} from "./plan.js";

const textField: IndexField = {
  type: "String",
  codec: "text-v1",
  nullable: false,
};
type Reference<T> = T extends readonly unknown[]
  ? { readonly [K in keyof T]: Reference<T[K]> }
  : Expression<T>;
type HitReferences<H extends IndexHit> = {
  readonly key: Reference<H["key"]>;
  readonly documentId: Expression<string>;
} & (H extends { itemId: infer I }
  ? { readonly itemId: Reference<I> }
  : object) &
  (H extends { value: infer V }
    ? { readonly value: { readonly [P in keyof V]: Expression<V[P]> } }
    : object);
type MapColumns = Readonly<
  Record<string, Expression<IndexScalar> | AmountPart>
>;
type Mapped<C, FromHit extends boolean = false> = {
  [K in keyof C]: C[K] extends Expression<infer T>
    ? FromHit extends true
      ? T
      : ModelExpressionOutput<T>
    : C[K] extends AmountPart
      ? string
      : never;
} & { $id: string };
type Projector<M extends SourceModule, C> = (
  context: ModelColumnContext<ModuleState<M>> & AmountContext,
) => C;
type ByVersion<M extends SourceModule> = {
  [V in M["version"]]: Projector<
    Extract<M, { version: V }> extends never ? M : Extract<M, { version: V }>,
    MapColumns
  >;
};
type Mapper = (context: never) => unknown;
type InputSource =
  | SourceModule
  | readonly SourceModule[]
  | IndexHandle
  | { kind: "drive-folder"; version: 1 };

function modelBinding(model: SourceModule, project?: Mapper): SourceBinding {
  if (
    !object(model) ||
    !object(model.documentModel) ||
    !object(model.documentModel.global) ||
    !object(model.definition) ||
    !object(model.definition.model) ||
    !isList(model.definition.specifications)
  )
    fail("SOURCE", "Expected a materialized model.", ["sources"]);
  const documentType = model.documentModel.global.id;
  if (
    !documentType ||
    !Number.isSafeInteger(model.version) ||
    model.version < 1 ||
    model.definition.model.documentType !== documentType ||
    !model.definition.specifications.some(
      (spec) => spec.version === model.version,
    )
  ) {
    fail(
      "SOURCE",
      "Expected a materialized model with the matching version specification.",
      ["sources"],
    );
  }
  return {
    kind: "model",
    documentType,
    version: model.version,
    direct: !project,
    columns: project
      ? projectedColumns(model, project)
      : compileModelColumns(model),
  };
}

function hitBinding(handle: IndexHandle, project: Mapper): SourceBinding {
  if (
    handle.source !== "model" ||
    handle.kind !== "ordered" ||
    !["document", "item", "set"].includes(handle.mode)
  ) {
    fail(
      "SOURCE",
      "from(handle, …) requires an ordered model index with individual contributions.",
      ["sources"],
    );
  }
  validateModelIndex(handle);
  const refs = new Map<unknown, HitColumn>();
  function slot(value: HitColumn) {
    const ref = Object.freeze({});
    refs.set(ref, value);
    return ref;
  }
  const input = Object.freeze({
    documentId: slot({ part: "documentId" }),
    key: Object.freeze(
      handle.key.map((_, index) => slot({ part: "key", index })),
    ),
    value: Object.freeze(
      Object.fromEntries(
        Object.keys(handle.include).map((name) => [
          name,
          slot({ part: "value", name }),
        ]),
      ),
    ),
    ...(handle.itemId && {
      itemId: Array.isArray(handle.itemId)
        ? Object.freeze(
            handle.itemId.map((_, index) => slot({ part: "itemId", index })),
          )
        : slot({ part: "itemId" }),
    }),
  });
  const selection = project(input as never);
  if (!object(selection))
    fail("SOURCE", "Return a synchronous map of hit columns.", ["sources"]);
  const columns = Object.fromEntries(
    Object.entries(selection).map(([name, ref]) => {
      checkName(name, ["sources", name]);
      const column = refs.get(ref);
      if (!column)
        fail(
          "PATH",
          `'${name}' is not an input key slot, item ID or included field.`,
          ["sources", name],
        );
      return [name, column];
    }),
  );
  return { kind: "index", handle, columns };
}

export function from(source: {
  readonly kind: "drive-folder";
  readonly version: 1;
}): Relation<{ nodeId: string }>;
export function from<H extends IndexHandle, const C extends MapColumns>(
  handle: H,
  project: (hit: HitReferences<IndexHitOf<H>>) => C,
): Relation<
  Mapped<C, true> &
    (IndexHitOf<H> extends { itemId: infer I } ? { $itemId: I } : object)
>;
export function from<const M extends SourceModule, const C extends MapColumns>(
  model: M,
  project: Projector<M, C>,
): Relation<Mapped<C>>;
export function from<
  const M extends readonly SourceModule[],
  const C extends MapColumns,
>(models: M, project: Projector<M[number], C>): Relation<Mapped<C>>;
export function from<
  const M extends readonly SourceModule[],
  const P extends ByVersion<M[number]>,
>(models: M, project: P): Relation<Mapped<ReturnType<P[M[number]["version"]]>>>;
export function from(
  source: InputSource,
  project?: Mapper | Record<number, Mapper>,
): Relation {
  return checkedDeclaration(() => relation(source, project), "SOURCE");
}

function relation(
  source: InputSource,
  project?: Mapper | Record<number, Mapper>,
): Relation {
  if (!Array.isArray(source) && "kind" in source && !("source" in source)) {
    checkKeys(source, ["kind", "version"], ["sources"], "CAPABILITY");
    if (
      !Object.is(source.kind, "drive-folder") ||
      !Object.is(source.version, 1) ||
      project !== undefined
    )
      fail(
        "CAPABILITY",
        "Use the drive-folder version 1 structural source without a callback.",
        ["sources"],
      );
    return { bindings: [{ kind: "drive-folder", version: 1 }] };
  }
  if (!project)
    fail("SOURCE", "Supply an explicit projection for from().", ["sources"]);
  if ("source" in source) {
    if (typeof project !== "function")
      fail("SOURCE", "A model index needs a hit projection.", ["sources"]);
    return { bindings: [hitBinding(source, project)] };
  }
  const models: readonly SourceModule[] = Array.isArray(source)
    ? source
    : [source];
  if (
    !models.length ||
    new Set(models.map((m) => m.version)).size !== models.length ||
    new Set(models.map((m) => m.documentModel.global.id)).size !== 1
  ) {
    fail("SOURCE", "Bind distinct versions of a single document family.", [
      "sources",
    ]);
  }
  if (typeof project !== "function") {
    checkKeys(
      project,
      models.map((m) => String(m.version)),
      ["sources"],
      "SOURCE",
    );
    if (models.some((m) => typeof project[m.version] !== "function"))
      fail("SOURCE", "Declare one projection per version.", ["sources"]);
  }
  const bindings = models.map((model) =>
    modelBinding(
      model,
      typeof project === "function" ? project : project[model.version],
    ),
  );
  return { bindings };
}

export function bindSources(sources: Sources): Relations {
  if (!object(sources) || !Object.keys(sources).length)
    fail("SOURCE", "Declare at least one source.", ["sources"]);
  checkKeys(sources, Object.keys(sources), ["sources"], "SOURCE");
  return Object.fromEntries(
    Object.entries(sources).map(([alias, source]) => {
      checkName(alias, ["sources", alias]);
      return [
        alias,
        "bindings" in source ? source.bindings : [modelBinding(source)],
      ];
    }),
  );
}

function hitField(column: HitColumn, handle: IndexHandle): IndexField {
  if (column.part === "key") {
    checkKeys(column, ["part", "index"]);
    if (Number.isInteger(column.index) && handle.key[column.index]) {
      const key = handle.key[column.index];
      return {
        ...fieldOf(key),
        nullable: key.nullable && key.nulls !== "skip",
      };
    }
  } else if (column.part === "value") {
    checkKeys(column, ["part", "name"]);
    if (Object.hasOwn(handle.include, column.name))
      return handle.include[column.name];
  } else if (column.part === "documentId") {
    checkKeys(column, ["part"]);
    return textField;
  } else if (Object.is(column.part, "itemId")) {
    checkKeys(column, ["part", "index"]);
    const item = handle.itemId;
    if (item && !isList(item) && column.index === undefined) return item;
    if (
      isList(item) &&
      column.index !== undefined &&
      Number.isInteger(column.index) &&
      item.at(column.index) &&
      column.index >= 0
    )
      return item[column.index];
  }
  return fail("PATH", "An upstream index column is unresolved.", ["sources"]);
}

function sourceFields(
  binding: SourceBinding,
  modules?: readonly SourceModule[],
): Fields {
  if (isHistoryBinding(binding)) return historySourceFields(binding, modules);
  if (binding.kind === "drive-folder") {
    checkKeys(binding, ["kind", "version"]);
    if (!Object.is(binding.version, 1))
      fail("CAPABILITY", "Unsupported drive-folder version.", ["sources"]);
    return { nodeId: textField };
  }
  const { documentType, version } =
    binding.kind === "model" ? binding : binding.handle;
  if (
    !documentType ||
    typeof documentType !== "string" ||
    !Number.isSafeInteger(version) ||
    !version ||
    version < 1
  )
    fail("SOURCE", "Invalid document type or model version.", ["sources"]);
  const module = modules?.find(
    (m) => m.documentModel.global.id === documentType && m.version === version,
  );
  if (modules && !module)
    fail("SOURCE", `Required version ${documentType}@${version} is missing.`, [
      "sources",
    ]);
  const result: Record<string, IndexField> = { $id: textField };
  if (!object(binding.columns))
    fail("SOURCE", "Invalid source column mapping.", ["sources"]);
  if (binding.kind === "model") {
    checkKeys(binding, [
      "kind",
      "direct",
      "documentType",
      "version",
      "columns",
    ]);
    if (typeof binding.direct !== "boolean")
      fail("SOURCE", "Expected a direct or projected model binding.", [
        "sources",
      ]);
    for (const [name, expr] of Object.entries(binding.columns)) {
      checkName(name, ["sources", name]);
      if (isAmountColumn(expr)) {
        if (binding.direct)
          fail("SOURCE", "An Amount needs an explicit from() conversion.", [
            "sources",
            name,
          ]);
        validateAmountColumn(expr, module);
      } else validateModelColumn(expr, module);
      if (
        binding.direct &&
        (expr.kind !== "reference" ||
          expr.path.length !== 3 ||
          expr.path[0] !== "state" ||
          expr.path[1] !== "global" ||
          expr.path[2] !== name)
      )
        fail("SOURCE", "A direct binding must refer to a global scalar.", [
          "sources",
          name,
        ]);
      result[name] = expr.field;
    }
  } else if (Object.is(binding.kind, "index")) {
    checkKeys(binding, ["kind", "handle", "columns"]);
    const h = binding.handle;
    if (
      h.source !== "model" ||
      h.kind !== "ordered" ||
      !["document", "item", "set"].includes(h.mode)
    )
      fail(
        "SOURCE",
        "An upstream relation must produce individual model contributions.",
        ["sources"],
      );
    validateModelIndex(h, module);
    if (module && module.indexes?.[h.name]?.planDigest !== h.planDigest)
      fail("SOURCE", `Missing or replaced upstream plan ${h.name}.`, [
        "sources",
      ]);
    if (h.itemId && !isList(h.itemId)) result.$itemId = h.itemId;
    for (const [name, column] of Object.entries(binding.columns)) {
      checkName(name, ["sources", name]);
      result[name] = hitField(column, h);
    }
  } else fail("SOURCE", "Unknown source kind.", ["sources"]);
  return result;
}

export function sourceTables(
  sources: Relations,
  modules?: readonly SourceModule[],
): FieldTable {
  if (!object(sources) || !Object.keys(sources).length)
    fail("SOURCE", "No declared sources.", ["sources"]);
  return Object.fromEntries(
    Object.entries(sources).map(([alias, bindings]) => {
      checkName(alias, ["sources", alias]);
      if (!isList(bindings) || !bindings.length)
        fail("SOURCE", "Expected one or more source bindings.", [
          "sources",
          alias,
        ]);
      const first = bindings[0];
      if (
        bindings.length > 1 &&
        (first.kind !== "model" ||
          bindings.some(
            (b) => b.kind !== "model" || b.documentType !== first.documentType,
          ) ||
          new Set(
            bindings.filter((b) => b.kind === "model").map((b) => b.version),
          ).size !== bindings.length)
      ) {
        fail("SOURCE", "Use distinct versions of one family.", [
          "sources",
          alias,
        ]);
      }
      const fields = bindings.map((binding) => sourceFields(binding, modules));
      if (first.kind === "model" && bindings.length > 1) {
        for (const [name, expr] of Object.entries(first.columns)) {
          const shape = isAmountColumn(expr) ? expr.amount : null;
          for (const binding of bindings.slice(1)) {
            if (binding.kind !== "model") continue;
            const peer = binding.columns[name];
            if (!same(shape, isAmountColumn(peer) ? peer.amount : null))
              fail("SOURCE", "All versions need the same Amount conversion.", [
                "sources",
                alias,
                name,
              ]);
          }
        }
      }
      if (
        fields.some(
          (m) =>
            Object.keys(m).length !== Object.keys(fields[0]).length ||
            Object.keys(fields[0]).some(
              (k) => !Object.hasOwn(m, k) || !compatible(fields[0][k], m[k]),
            ),
        )
      ) {
        fail(
          "SOURCE",
          "Version projections must have the same column names and compatible codecs.",
          ["sources", alias],
        );
      }
      return [alias, fields[0]];
    }),
  );
}

export function dependencies(
  sources: Relations,
  columns: PackagePlan["columns"],
  access?: IndexAccess,
): IndexDependency[] {
  const deps: IndexDependency[] = [];
  for (const alias of Object.keys(sources).sort()) {
    const names = columns[alias];
    for (const binding of sources[alias]) {
      if (isHistoryBinding(binding)) {
        deps.push(historyDependency(binding, alias, names, access));
        continue;
      }
      if (binding.kind === "drive-folder") {
        if (access?.scope !== "drive")
          fail("ACCESS", "The folder source requires a declared drive slot.", [
            "access",
          ]);
        deps.push({
          kind: "drive-folder",
          alias,
          documentType: "drive-folder",
          version: 1,
          paths: [["nodeId"]],
        });
        continue;
      }
      const paths = new Map<string, IndexPath>();
      const add = (p: IndexPath) => paths.set(JSON.stringify(p), p);
      if (names.includes("$id")) add(["header", "id"]);
      const sortedPaths = () =>
        [...paths.keys()].sort().map((k) => paths.get(k)!);
      if (binding.kind === "model") {
        const roots = new Set<string>(binding.direct ? ["global"] : []);
        for (const [name, expr] of Object.entries(binding.columns)) {
          visitIndexFields(expr, ({ path }) => {
            roots.add(path[0] === "header" ? "header" : path[1]);
            if (names.includes(name)) add(path);
          });
        }
        if (!roots.size)
          fail("SOURCE", "An explicit map must name a document domain.", [
            "sources",
            alias,
          ]);
        for (const root of roots) {
          if (
            ![...paths.values()].some((path) =>
              root === "header"
                ? path[0] === "header"
                : path[0] === "state" && path[1] === root,
            )
          )
            add(root === "header" ? ["header"] : ["state", root]);
        }
        deps.push({
          alias,
          documentType: binding.documentType,
          version: binding.version,
          paths: sortedPaths(),
        });
      } else {
        const h = binding.handle;
        if (
          h.access?.scope === "drive" &&
          (access?.scope !== "drive" ||
            (h.access.traversal !== "descendants" &&
              access.traversal === "descendants"))
        )
          fail(
            "ACCESS",
            "The composed plan must preserve the upstream drive and traversal.",
            ["access", alias],
          );
        for (const dep of h.dependencies) {
          for (const path of dep.paths) add(path);
          const audiences = [
            ...new Set([
              ...(dep.audiences ?? []),
              ...(h.access?.audience ? [h.access.audience] : []),
            ]),
          ].sort();
          deps.push({
            ...dep,
            alias,
            paths: sortedPaths(),
            index: { name: h.name, planDigest: h.planDigest },
            ...(audiences.length && { audiences }),
          });
        }
      }
    }
  }
  return deps;
}

function projectedHit(hit: IndexHit, column: HitColumn): unknown {
  switch (column.part) {
    case "key":
      return hit.key[column.index];
    case "itemId":
      return column.index === undefined
        ? hit.itemId
        : hit.itemId?.[column.index];
    case "value":
      return hit.value?.[column.name];
    case "documentId":
      return hit.documentId;
  }
}

const encoder = new TextEncoder();

export async function projectIndexSource(
  handle: IndexHandle,
  alias: string,
  doc: IndexSourceDocument,
  executor?: Parameters<typeof projectModelIndex>[2] & {
    readonly onSkipped?: (items: IndexProjection["skipped"]) => void;
  },
): Promise<readonly IndexContribution[]> {
  const plan = handle as PackagePlan;
  const source = plan.sources[alias];
  if (
    !Object.hasOwn(plan.sources, alias) ||
    source[0].kind === "drive-folder" ||
    isHistoryBinding(source[0])
  )
    return reject("INDEX_CAPABILITY_MISSING");
  executor?.signal?.throwIfAborted();
  if (executor?.restrictions) validateIndexAccess(plan, executor.restrictions);
  const header = member(doc, "header", ["header"]);
  const state = member(doc, "state", ["state"]);
  const metadata = member(state, "document", ["state", "document"]);
  const inputVersion = member(metadata, "version", [
    "state",
    "document",
    "version",
  ]);
  if (
    typeof inputVersion !== "number" ||
    !Number.isSafeInteger(inputVersion) ||
    inputVersion < 0
  )
    reject("INDEX_UNAVAILABLE");
  const version = normalizeDocumentModelVersion(inputVersion);
  function identifier(key: string): string {
    const path = ["header", key];
    const value = member(header, key, path);
    if (typeof value !== "string" || !value) reject("INDEX_UNAVAILABLE");
    decodeScalar(textField, { value, path });
    return value;
  }
  const documentId = identifier("id");
  const branch = identifier("branch");
  const documentType = member(header, "documentType", [
    "header",
    "documentType",
  ]);
  const binding = source.find((s) =>
    s.kind === "index" ? s.handle.version === version : s.version === version,
  );
  if (!binding || binding.kind === "drive-folder" || isHistoryBinding(binding))
    return [];
  if (
    documentType !== undefined &&
    documentType !==
      (binding.kind === "model"
        ? binding.documentType
        : binding.handle.documentType)
  )
    return [];
  const dependency = plan.dependencies.find(
    (dep) => dep.alias === alias && dep.version === version,
  );
  if (!dependency) reject("INDEX_UNAVAILABLE");
  for (const scope of ["global", "local"]) {
    if (
      dependency.paths.some(
        (path) => path[0] === "state" && path[1] === scope,
      ) &&
      !object(member(state, scope, ["state", scope]))
    )
      throw new ModelIndexError(
        "INPUT",
        "An eligible scope is required for this source.",
        ["state", scope],
      );
  }
  const names = plan.columns[alias];
  function contribution(
    read: (name: string) => unknown,
    itemId?: IndexIdentity,
    setKey?: string,
  ): Contribution {
    const columns: Record<string, unknown> = {};
    for (const name of names) {
      const value =
        name === "$id" ? documentId : name === "$itemId" ? itemId : read(name);
      if (value !== undefined) columns[name] = value;
    }
    return {
      documentId,
      branch,
      ...(itemId !== undefined && { itemId }),
      ...(setKey !== undefined && { setKey }),
      columns,
    };
  }
  let rows: Contribution[];
  const {
    items,
    rows: maxRows,
    bytes,
    keyBytes,
  } = handle.limits || executor?.limits
    ? effectiveIndexLimits(handle, executor?.limits)
    : defaultIndexLimits;
  if (binding.kind === "model") {
    const converted = new Map<string, string>();
    for (const name of names) {
      const expr = binding.columns[name];
      if (isAmountColumn(expr)) {
        const value = amountValue(expr, doc);
        if (value === undefined) return [];
        converted.set(name, value);
      }
    }
    rows = [
      contribution((name) => {
        const expression = binding.columns[name];
        if (isAmountColumn(expression)) return converted.get(name);
        if (
          expression.kind === "reference" &&
          expression.optional &&
          readPath(doc, { ...expression, optional: expression.optional })
            .value === undefined
        )
          return;
        return evaluateModelColumn(expression, doc);
      }),
    ];
  } else {
    const projection = await projectModelIndex(binding.handle, doc, {
      ...executor,
      limits: { items, rows: maxRows, bytes, keyBytes },
    });
    executor?.onSkipped?.(projection.skipped);
    rows = projection.entries.map((hit: IndexHit) => {
      const setKey =
        binding.handle.mode === "set"
          ? Array.from(encodeIndexKey(binding.handle.key, hit.key), (byte) =>
              byte.toString(16).padStart(2, "0"),
            ).join("")
          : undefined;
      return contribution(
        (name) => projectedHit(hit, binding.columns[name]),
        hit.itemId,
        setKey,
      );
    });
  }
  if (rows.length > maxRows || rows.length > items) reject("INDEX_LIMIT");
  const json = JSON.stringify(rows);
  if (json.length > bytes || encoder.encode(json).length > bytes)
    reject("INDEX_LIMIT");
  return rows;
}
