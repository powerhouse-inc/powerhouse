import type { DefinitionPath } from "../../../../document-model/index.js";
import { normalizeDocumentModelVersion } from "../../../../document-model/version.js";
import { canonicalJson } from "../../../kernel/primitives.js";
import type {
  IndexField,
  IndexHandle,
  IndexHit,
  IndexIdentity,
  IndexPath,
  IndexProjection,
  IndexScalar,
  IndexSourceDocument,
} from "../contract.js";
import { effectiveIndexLimits } from "../query.js";
import {
  compareIndexHits,
  encodeIndexKey,
  normalizeIndexScalar,
} from "../values.js";
import { identityFields } from "./bindings.js";
import { array, ModelIndexError, record } from "./error.js";
import {
  evaluateIndexExpression,
  visitIndexFields,
  type IndexExpression,
  type IndexReference,
} from "./expressions.js";
import { decodeScalar, type Located, member, readPath } from "./input.js";
import type { ModelIndexOptions, ModelIndexPlan } from "./plan.js";
import { startsWith } from "./schema.js";
import { executeSelector } from "./selector.js";
import { checkedModelIndex } from "./validate.js";

type Limits = Required<NonNullable<ModelIndexOptions["limits"]>>;
const encoder = new TextEncoder();
const text: IndexField = { type: "String", codec: "text-v1", nullable: false };
const versionPath = ["state", "document", "version"];

function source(
  doc: IndexSourceDocument,
  paths: readonly IndexPath[],
  plan?: ModelIndexPlan,
) {
  const header = member(doc, "header", ["header"]);
  const state = member(doc, "state", ["state"]);
  const scope = member(state, "document", ["state", "document"]);
  const version = member(scope, "version", versionPath);
  if (
    version != null &&
    (typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 0)
  )
    throw new ModelIndexError(
      "INPUT",
      "Invalid document version.",
      versionPath,
    );
  const effective = normalizeDocumentModelVersion(version);
  function required(key: string) {
    const path = ["header", key];
    const value = member(header, key, path);
    if (typeof value !== "string" || !value)
      throw new ModelIndexError(
        "INPUT",
        "A document ID and branch are required.",
        path,
      );
    decodeScalar(text, { value, path });
    return value;
  }
  const identity = { documentId: required("id"), branch: required("branch") };
  const type = member(header, "documentType", ["header", "documentType"]);
  if (plan && type !== undefined && type !== plan.documentType)
    throw new ModelIndexError(
      "INPUT",
      "The document type does not match this index.",
      ["header", "documentType"],
    );
  const document = {
    header,
    state: Object.create(null) as Record<string, unknown>,
  };
  document.state.document = { version: effective };
  if (!plan || effective === plan.version)
    for (const root of ["global", "local"]) {
      if (!paths.some((path) => path[0] === "state" && path[1] === root))
        continue;
      const value = member(state, root, ["state", root]);
      if (value !== undefined) document.state[root] = value;
    }
  return { document, identity, effective };
}

type Item = Located & { readonly prefix: number; readonly id?: string };
function readReference(
  document: unknown,
  items: readonly Item[],
  reference: IndexReference,
): Located {
  const selected = readPath(
    document,
    { ...reference, optional: reference.optional ?? [] },
    items,
  );
  const value =
    selected.value === undefined
      ? undefined
      : decodeScalar(reference.field, selected);
  return { path: selected.path, value };
}

function reader(document: unknown, items: readonly Item[]) {
  const inputs = new Map<IndexReference, Located>();
  const lookup = (ref: IndexReference) => {
    let input = inputs.get(ref);
    if (!input) {
      input = readReference(document, items, ref);
      inputs.set(ref, input);
    }
    return input;
  };
  return {
    lookup,
    validate: (expr: IndexExpression) => visitIndexFields(expr, lookup),
    evaluate: (expr: IndexExpression) =>
      evaluateIndexExpression(expr, (_alias, _path, ref) => lookup(ref).value),
  };
}

export function evaluateModelColumn(
  expression: IndexExpression,
  doc: IndexSourceDocument,
): IndexScalar {
  const paths: IndexPath[] = [];
  visitIndexFields(expression, (ref) => paths.push(ref.path));
  const { document } = source(doc, paths);
  const fields = reader(document, []);
  fields.validate(expression);
  return fields.evaluate(expression);
}

function identity(value: unknown, path: DefinitionPath): string {
  if (typeof value !== "string" || !value)
    throw new ModelIndexError(
      "IDENTITY",
      "Expected a nonempty string ID.",
      path,
    );
  try {
    normalizeIndexScalar(text, value);
  } catch {
    throw new ModelIndexError("IDENTITY", "Invalid item ID.", path);
  }
  return value;
}

function unique(
  seen: Map<string, DefinitionPath>,
  key: string,
  path: DefinitionPath,
) {
  const first = seen.get(key);
  if (first)
    throw new ModelIndexError(
      "IDENTITY",
      "Duplicate item identity within one document.",
      path,
      [first],
    );
  seen.set(key, path);
}

class Projection {
  private readonly entries: IndexHit[] = [];
  private readonly skipped: IndexProjection["skipped"][number][] = [];
  private readonly keys = new Set<string>();
  private readonly limits: Limits;
  private items = 0;
  private bytes = 0;
  constructor(
    private readonly plan: ModelIndexPlan,
    private readonly document: unknown,
    private readonly root: { documentId: string; branch: string },
    private readonly options: ModelIndexOptions,
  ) {
    const limits =
      options.limits === undefined
        ? {}
        : record(
            options.limits,
            ["limits"],
            ["items", "rows", "bytes", "keyBytes"],
            "LIMIT",
          );
    for (const [name, value] of Object.entries(limits)) {
      if (
        typeof value !== "number" ||
        !Number.isSafeInteger(value) ||
        value < 1
      )
        throw new ModelIndexError(
          "LIMIT",
          "Use a positive safe integer for the projection limit.",
          ["limits", name],
        );
    }
    this.limits = effectiveIndexLimits(plan, limits);
  }
  result(): IndexProjection {
    return {
      entries: this.entries.sort((a, b) => compareIndexHits(this.plan, a, b)),
      skipped: this.skipped,
    };
  }
  private skip(path: DefinitionPath, reason: string) {
    this.skipped.push({ path, reason });
  }
  private emit(
    key: readonly IndexScalar[],
    path: DefinitionPath,
    itemId?: IndexIdentity,
    value?: Readonly<Record<string, IndexScalar>>,
  ) {
    const entry: IndexHit = {
      ...this.root,
      key,
      ...(itemId !== undefined && { itemId }),
      ...(value && { value }),
    };
    const json = canonicalJson(entry);
    if (
      json.length > this.limits.bytes ||
      (this.bytes += encoder.encode(json).length) > this.limits.bytes ||
      this.entries.length >= this.limits.rows ||
      encodeIndexKey(this.plan.key, key).length > this.limits.keyBytes
    ) {
      throw new ModelIndexError(
        "LIMIT",
        "Projection output exceeds its row, key or byte limit.",
        path,
      );
    }
    this.entries.push(entry);
  }
  private row(items: readonly Item[]) {
    const plan = this.plan;
    const path = items.at(-1)?.path ?? [];
    const fields = reader(this.document, items);
    let expressions = plan.expressions;
    if (plan.match) {
      const input = readPath(this.document, plan.match, items);
      if (input.value == null) return this.skip(input.path, "no-match");
      const name = member(input.value, "__typename", [
        ...input.path,
        "__typename",
      ]);
      if (typeof name !== "string" || !Object.hasOwn(plan.match.arms, name))
        throw new ModelIndexError(
          "INPUT",
          "Expected a declared type discriminator.",
          [...input.path, "__typename"],
        );
      expressions = plan.match.arms[name] ?? undefined;
      if (!expressions) return this.skip(input.path, "no-match");
    }
    if (!expressions)
      throw new ModelIndexError("EXPRESSION", "Missing key expressions.");
    expressions.forEach(fields.validate);
    Object.values(plan.values ?? {}).forEach(fields.validate);
    plan.where?.forEach(fields.validate);
    let allowed: boolean | null = true;
    for (const predicate of plan.where ?? []) {
      const value = fields.evaluate(predicate);
      if (value === false) return this.skip(path, "predicate");
      if (value === null) allowed = null;
    }
    if (!allowed) return this.skip(path, "predicate");
    const key = expressions.map(fields.evaluate);
    for (const [i, value] of key.entries()) {
      if (value !== null || plan.key[i].nulls !== "skip") continue;
      const expr = expressions[i];
      const input =
        expr.kind === "reference" ? fields.lookup(expr) : { path, value };
      return this.skip(
        input.path,
        input.value === undefined ? "missing-key" : "null-key",
      );
    }
    if (plan.mode === "set") {
      const encoded = canonicalJson(key);
      if (this.keys.has(encoded)) return this.skip(path, "duplicate-set-key");
      this.keys.add(encoded);
    }
    const value =
      plan.values &&
      Object.fromEntries(
        Object.entries(plan.values).map(([name, expr]) => [
          name,
          fields.evaluate(expr),
        ]),
      );
    const ids = items.map((item) => item.id!);
    this.emit(
      key,
      path,
      plan.id ? (ids.length === 1 ? ids[0] : ids) : undefined,
      value,
    );
  }
  private collection(level: number, parents: readonly Item[]): Item[] {
    const list = this.plan.each![level];
    const { value, path } = readPath(this.document, list, parents);
    if (value == null || (Array.isArray(value) && !value.length)) {
      this.skip(path, "empty-list");
      return [];
    }
    if (
      Array.isArray(value) &&
      (this.items += value.length) > this.limits.items
    )
      throw new ModelIndexError("LIMIT", "Too many visited list items.", path);
    const seen = new Map<string, DefinitionPath>();
    const reference = this.plan.id?.[level];
    const items: Item[] = [];
    for (const [i, element] of array(value, path).entries()) {
      const item: Item = {
        path: [...path, i],
        value: element,
        prefix: list.path.length,
      };
      if (element === null) {
        this.skip(item.path, "null-item");
        continue;
      }
      if (element === undefined)
        throw new ModelIndexError("INPUT", "Undefined list member.", item.path);
      if (!reference) {
        items.push(item);
        continue;
      }
      let selected: Located;
      try {
        const bound = [...parents];
        bound[level] = item;
        selected = readReference(this.document, bound, reference);
      } catch (error) {
        throw new ModelIndexError(
          "IDENTITY",
          "A required item ID is missing or malformed.",
          error instanceof ModelIndexError ? error.path : item.path,
        );
      }
      const id = identity(selected.value, selected.path);
      unique(seen, id, selected.path);
      items.push({ ...item, id });
    }
    return items;
  }
  expand(parents: readonly Item[] = []) {
    this.options.signal?.throwIfAborted();
    const { maxPairs, each } = this.plan;
    if (!each || parents.length === each.length) return this.row(parents);
    if (maxPairs !== undefined) {
      const left = this.collection(0, []);
      const right = this.collection(1, []);
      const size = left.length * right.length;
      if (size > maxPairs || this.items + size > this.limits.items)
        throw new ModelIndexError(
          "LIMIT",
          "Pair expansion exceeds the declared maximum.",
        );
      for (const a of left) for (const b of right) this.row([a, b]);
      return;
    }
    for (const item of this.collection(parents.length, parents))
      this.expand([...parents, item]);
  }
  async select() {
    const { plan } = this;
    const result = await executeSelector(
      plan,
      plan.selector!,
      this.document,
      this.options,
      this.limits,
    );
    if (!plan.itemId && result === null) return this.skip([], "selector-skip");
    const many = plan.itemId !== undefined;
    const include = Object.keys(plan.include);
    const rows = many ? array(result, ["select"], "SELECTOR") : [result];
    if (rows.length > this.limits.items)
      throw new ModelIndexError("LIMIT", "Selector returned too many rows.");
    const seen = new Map<string, DefinitionPath>();
    for (const [i, row] of rows.entries()) {
      const path = many ? ["select", i] : ["select"];
      const data =
        many || include.length
          ? record(
              row,
              path,
              [
                "key",
                ...(many ? ["id"] : []),
                ...(include.length ? ["value"] : []),
              ],
              "SELECTOR",
            )
          : { key: row };
      let itemId: IndexIdentity | undefined;
      if (plan.itemId) {
        const idPath = [...path, "id"];
        const fields = identityFields(plan.itemId);
        if (Array.isArray(plan.itemId)) {
          const ids = array(data.id, idPath, "IDENTITY");
          if (ids.length !== fields.length)
            throw new ModelIndexError(
              "IDENTITY",
              "Selector returned the wrong ID tuple length.",
              idPath,
            );
          itemId = ids.map((id, j) => identity(id, [...idPath, j]));
        } else itemId = identity(data.id, idPath);
        unique(seen, canonicalJson(itemId), idPath);
      }
      const keyPath = [...path, "key"];
      const tuple = array(data.key, keyPath, "SELECTOR");
      if (tuple.length !== plan.key.length)
        throw new ModelIndexError(
          "SELECTOR",
          "Expected exactly one result per key component.",
          keyPath,
        );
      function scalar(
        field: IndexField,
        raw: unknown,
        location: DefinitionPath,
      ) {
        try {
          return normalizeIndexScalar(field, raw);
        } catch {
          throw new ModelIndexError(
            "SELECTOR",
            `Invalid result for ${field.type}.`,
            location,
          );
        }
      }
      const key = tuple.map((raw, j) =>
        scalar(plan.key[j], raw, [...keyPath, j]),
      );
      let value: Record<string, IndexScalar> | undefined;
      if (include.length) {
        const payload = record(
          data.value,
          [...path, "value"],
          include,
          "SELECTOR",
        );
        if (include.some((name) => !Object.hasOwn(payload, name)))
          throw new ModelIndexError(
            "SELECTOR",
            "The result is missing a declared payload field.",
            [...path, "value"],
          );
        value = Object.fromEntries(
          include.map((name) => [
            name,
            scalar(plan.include[name], payload[name], [...path, "value", name]),
          ]),
        );
      }
      const skip = key.findIndex(
        (value, j) => value === null && plan.key[j].nulls === "skip",
      );
      if (skip < 0) this.emit(key, path, itemId, value);
      else this.skip([...keyPath, skip], "null-key");
    }
  }
}

export async function projectModelIndex(
  handle: IndexHandle,
  doc: IndexSourceDocument,
  options: ModelIndexOptions = {},
): Promise<IndexProjection> {
  options.signal?.throwIfAborted();
  const plan = checkedModelIndex(handle);
  const paths = plan.dependencies[0].paths;
  for (const restriction of options.restrictions ?? []) {
    if (
      restriction.documentType !== plan.documentType ||
      restriction.version !== plan.version
    )
      continue;
    for (const denied of restriction.deny) {
      if (
        paths.some(
          (path) => startsWith(path, denied) || startsWith(denied, path),
        )
      )
        throw new ModelIndexError(
          "ACCESS",
          "The projection includes a restricted field. Select narrower inputs.",
          denied,
        );
    }
  }
  const { effective, identity: root, document } = source(doc, paths, plan);
  if (effective !== plan.version)
    return {
      entries: [],
      skipped: [{ path: versionPath, reason: "outside-version" }],
    };
  const projection = new Projection(plan, document, root, options);
  if (plan.selector) await projection.select();
  else projection.expand();
  return projection.result();
}
