import { canonicalJson, compareCodeUnits } from "../../../kernel/primitives.js";
import {
  sealIndexPlan,
  verifyIndexDigest,
  type IndexField,
  type IndexHandle,
  type IndexKeyField,
  type IndexPath,
} from "../contract.js";
import {
  accessOf,
  identityFields,
  selectorOf,
  validateBinding,
  validateLists,
} from "./bindings.js";
import { checkName, isList, ModelIndexError, record } from "./error.js";
import {
  validateIndexExpression,
  type IndexExpression,
  type IndexReference,
} from "./expressions.js";
import { orderedFields, sameDomain, validateModelField } from "./fields.js";
import { indexPlanLimits } from "./limits.js";
import type {
  ModelIndexPlan,
  ModelIndexSelector,
  ModelList,
  ModelModuleSource,
} from "./plan.js";
import {
  type ModelSchema,
  platformInput,
  schemaForModule,
  type Variant,
} from "./schema.js";

type Output = {
  readonly key: readonly IndexField[];
  readonly include: Readonly<Record<string, IndexField>>;
  readonly itemId?: IndexField | readonly IndexField[];
};
export type ModelDraft = Pick<
  ModelIndexPlan,
  | "expressions"
  | "values"
  | "where"
  | "each"
  | "maxPairs"
  | "id"
  | "declared"
  | "match"
> & {
  readonly selector?: Omit<ModelIndexSelector, "id">;
  readonly output?: Output;
  readonly order?: unknown;
  readonly access?: unknown;
  readonly limits?: unknown;
};

function equal(left: unknown, right: unknown) {
  return canonicalJson(left) === canonicalJson(right);
}

function checkSource(
  reference: IndexReference,
  each: readonly ModelList[],
  schema?: ModelSchema,
  variant?: Variant,
) {
  validateBinding(
    {
      alias: reference.alias,
      path: reference.path,
      optional: reference.optional ?? [],
    },
    each,
  );
  if (
    !reference.optional ||
    reference.field.nullable !== reference.optional.length > 0
  ) {
    throw new ModelIndexError(
      "SOURCE",
      "Reference nullability disagrees with its path.",
      reference.path,
    );
  }
  validateModelField(reference.field, reference.path);
  const platform = platformInput(reference.path);
  if (
    platform
      ? platform.shape.kind !== "scalar" ||
        !equal(platform.shape.field, reference.field)
      : reference.path.length <= 2
  ) {
    throw new ModelIndexError(
      "SOURCE",
      "The selected path must describe an approved scalar.",
      reference.path,
    );
  }
  if (schema) {
    const recovered = schema.reference(
      schema.locate(reference.path, reference.alias, each, variant),
    );
    if (!equal(reference, recovered))
      throw new ModelIndexError(
        "SOURCE",
        "The path does not match this source specification.",
        reference.path,
      );
  }
  return reference.field;
}

export function validateModelColumn(
  expression: IndexExpression,
  module?: ModelModuleSource,
) {
  const schema = module && schemaForModule(module);
  validateIndexExpression(expression, (_alias, _path, reference) =>
    checkSource(reference, [], schema),
  );
}

function declaredOutput(output: Output): Output {
  if (!isList(output.key))
    throw new ModelIndexError("SELECTOR", "Selector keys must be tuples.", [
      "key",
    ]);
  output.key.forEach((field, i) => validateModelField(field, ["key", i]));
  record(output.include, ["include"]);
  for (const [name, field] of Object.entries(output.include)) {
    checkName(name, ["include", name]);
    validateModelField(field, ["include", name]);
  }
  if (output.itemId !== undefined)
    identityFields(output.itemId).forEach((field, i) =>
      validateModelField(field, ["id", i]),
    );
  return output;
}

function projection(
  draft: ModelDraft,
  paths: IndexPath[],
  schema?: ModelSchema,
): Output {
  const { expressions, each = [], id, values, where, declared, match } = draft;
  validateLists(each, draft.maxPairs, schema);
  const check = (
    expr: IndexExpression,
    expected?: IndexField,
    variant?: Variant,
  ) => {
    validateIndexExpression(
      expr,
      (_alias, path, ref) => {
        paths.push(path);
        return checkSource(ref, each, schema, variant);
      },
      expected,
    );
    return expr.field;
  };
  let itemId: IndexField | readonly IndexField[] | undefined;
  if (id !== undefined) {
    if (!isList(id) || !each.length || each.length !== id.length)
      throw new ModelIndexError(
        "IDENTITY",
        "Include one stable ID from each bound list.",
        ["id"],
      );
    const fields = id.map((ref: IndexExpression, i) => {
      if (ref.kind !== "reference" || ref.alias !== "item" + i)
        throw new ModelIndexError(
          "IDENTITY",
          "Use the stable item ID at the matching list depth.",
          ["id", i],
        );
      return check(ref);
    });
    identityFields(fields);
    itemId = fields.length === 1 ? fields[0] : fields;
  } else if (draft.maxPairs !== undefined || each.length > 1) {
    throw new ModelIndexError(
      "IDENTITY",
      "Nested items need both parent and child identity.",
      ["id"],
    );
  }
  if (where !== undefined) {
    if (!isList(where) || !where.length || (each.length && where.length !== 1))
      throw new ModelIndexError(
        "EXPRESSION",
        "Expected an ordered list of predicates.",
        ["where"],
      );
    for (const predicate of where) {
      if (check(predicate).codec !== "boolean-v1")
        throw new ModelIndexError(
          "EXPRESSION",
          "A where predicate must be Boolean.",
          ["where"],
        );
    }
  }
  const include = Object.create(null) as Record<string, IndexField>;
  if (values !== undefined) {
    record(values, ["include"]);
    if (!Object.keys(values).length || (each.length && !itemId))
      throw new ModelIndexError(
        "IDENTITY",
        "A set has no unique item payload. Bind an item ID first.",
        ["include"],
      );
    for (const [key, expression] of Object.entries(values)) {
      checkName(key, ["include", key]);
      if (
        id?.some((ref) => equal(ref, expression)) ||
        (expression.kind === "reference" &&
          equal(expression.path, ["header", "id"]))
      ) {
        throw new ModelIndexError(
          "IDENTITY",
          "The hit already carries this ID.",
          ["include", key],
        );
      }
      include[key] = check(expression);
    }
  }
  let key: IndexField[] = [];
  if (match) {
    if (expressions || each.length || declared)
      throw new ModelIndexError(
        "EXPRESSION",
        "A match supplies its own complete document key.",
        ["match"],
      );
    record(match, ["match"], ["path", "optional", "alias", "arms"]);
    record(match.arms, ["match", "arms"]);
    validateBinding(match, []);
    paths.push(match.path);
    if (schema) {
      const located = schema.locate(match.path);
      if (
        !equal(located.optional, match.optional) ||
        !equal(schema.variants(located.type), Object.keys(match.arms).sort())
      ) {
        throw new ModelIndexError(
          "PATH",
          "Return one arm per variant or explicitly skip it.",
          match.path,
        );
      }
    }
    for (const [name, arm] of Object.entries(match.arms).sort(([a], [b]) =>
      compareCodeUnits(a, b),
    )) {
      if (arm === null) continue;
      if (!isList(arm) || !arm.length)
        throw new ModelIndexError(
          "EXPRESSION",
          "A non-skipped variant requires a key.",
          ["match", name],
        );
      const fields = arm.map((expr) =>
        check(expr, undefined, { name, path: match.path }),
      );
      if (!key.length) key = fields;
      else if (
        key.length !== fields.length ||
        key.some((field, i) => !sameDomain(field, fields[i]))
      ) {
        throw new ModelIndexError(
          "EXPRESSION",
          "All variant keys must share a signature.",
          ["match", name],
        );
      } else
        key = key.map((field, i) => ({
          ...field,
          nullable: field.nullable || fields[i].nullable,
        }));
    }
  } else {
    if (
      !isList(expressions) ||
      (declared !== undefined &&
        (!isList(declared) ||
          declared.length !== expressions.length ||
          each.length))
    ) {
      throw new ModelIndexError(
        "EXPRESSION",
        "Expected one expression per key position.",
        ["key"],
      );
    }
    key = expressions.map((expr, i) => {
      if (declared) validateModelField(declared[i], ["declared", i]);
      const inferred = check(expr, declared?.[i]);
      return declared?.[i] ?? inferred;
    });
  }
  for (const list of each) {
    if (
      !paths.some((path) => list.path.every((member, i) => member === path[i]))
    )
      paths.push(list.path);
  }
  return { key, include, ...(itemId && { itemId }) };
}

function checkEnumDomains(
  documentType: string,
  version: number,
  output: Output,
  schema?: ModelSchema,
) {
  const prefix = documentType + "@" + version + "/";
  const definitions = new Map<string, readonly string[]>();
  for (const field of [...output.key, ...Object.values(output.include)]) {
    if (field.codec !== "enum-v1") continue;
    if (!field.type.startsWith(prefix) || !field.enumValues)
      throw new ModelIndexError(
        "SOURCE",
        "An enum key must name its own versioned domain.",
      );
    const name = field.type.slice(prefix.length);
    checkName(name, ["key", name]);
    const known = definitions.get(name);
    if (known && !equal(known, field.enumValues))
      throw new ModelIndexError(
        "SOURCE",
        "Conflicting enum definitions for " + name + ".",
      );
    definitions.set(name, field.enumValues);
    schema?.declareEnum(name, field.enumValues);
  }
}

const compiled = new WeakSet<IndexHandle>();
export function assembleModelIndex(
  documentType: string,
  version: number,
  name: string,
  draft: ModelDraft,
  schema?: ModelSchema,
): ModelIndexPlan {
  checkName(name, [name]);
  if (
    typeof documentType !== "string" ||
    !documentType ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    (schema &&
      (version !== schema.version || documentType !== schema.documentType))
  ) {
    throw new ModelIndexError(
      "SOURCE",
      "Model identity does not match the source.",
    );
  }
  const { where, each, expressions, values, id, declared, maxPairs, match } =
    draft;
  const selector =
    draft.selector &&
    selectorOf(draft.selector, [documentType, version, name, "select"], schema);
  if (
    selector &&
    (where ||
      each ||
      expressions ||
      values ||
      id ||
      declared ||
      maxPairs !== undefined ||
      match ||
      !draft.output)
  ) {
    throw new ModelIndexError(
      "SELECTOR",
      "A selector declares its complete input and output signature.",
    );
  }
  if (each && !each.length)
    throw new ModelIndexError("REFERENCE", "A list binding cannot be empty.");
  const paths: IndexPath[] =
    selector?.signature.bindings.map((binding) => binding.path) ?? [];
  const output =
    selector && draft.output
      ? declaredOutput(draft.output)
      : projection(draft, paths, schema);
  if (!output.key.length)
    throw new ModelIndexError(
      "EXPRESSION",
      "An ordered model index requires a nonempty key.",
      ["key"],
    );
  checkEnumDomains(documentType, version, output, schema);
  const key = orderedFields(output.key, draft.order, ["order"]);
  const access =
    draft.access === undefined ? undefined : accessOf(draft.access);
  const limits =
    draft.limits === undefined ? undefined : indexPlanLimits(draft.limits);
  const unique = [
    ...new Map(paths.map((path) => [canonicalJson(path), path])).entries(),
  ]
    .sort(([a], [b]) => compareCodeUnits(a, b))
    .map(([, path]) => path);
  const plan = sealIndexPlan({
    formatVersion: 1,
    source: "model",
    kind: "ordered",
    name,
    version,
    documentType,
    scope: paths.some((path) => path[0] === "state" && path[1] === "local")
      ? "local"
      : "global",
    mode: output.itemId ? "item" : each ? "set" : "document",
    dependencies: [
      {
        alias: "doc",
        documentType,
        version,
        paths: unique,
        ...(access?.audience && { audiences: [access.audience] }),
      },
    ],
    key,
    include: output.include,
    ...(output.itemId && { itemId: output.itemId }),
    ...(where && { where }),
    ...(each && { each }),
    ...(id && { id }),
    ...(expressions && { expressions }),
    ...(values && { values }),
    ...(declared && { declared }),
    ...(maxPairs !== undefined && { maxPairs }),
    ...(match && { match }),
    ...(selector && { selector }),
    ...(access && { access }),
    ...(limits && { limits }),
  });
  compiled.add(plan);
  return plan;
}

function defaultOrder(field: IndexKeyField): IndexField {
  const { direction: _, nulls: __, ...output } = field;
  return output.enumValues
    ? { ...output, enumOrder: output.enumValues }
    : output;
}

function rehydrate(plan: ModelIndexPlan, module?: ModelModuleSource) {
  const {
    documentType,
    version,
    name,
    expressions,
    values,
    id,
    where,
    declared,
    each,
    maxPairs,
    match,
    access,
    limits,
    selector,
    itemId,
    include,
    key,
  } = plan;
  const order = key.map(({ direction, nulls, enumOrder }) => ({
    direction,
    nulls,
    ...(enumOrder && { enumOrder }),
  }));
  const output = selector && {
    key: key.map(defaultOrder),
    include,
    ...(itemId !== undefined && { itemId }),
  };
  const restored = assembleModelIndex(
    documentType,
    version,
    name,
    {
      expressions,
      values,
      id,
      where,
      declared,
      each,
      maxPairs,
      match,
      access,
      limits,
      selector,
      order,
      output,
    },
    module && schemaForModule(module),
  );
  if (!equal(plan, restored))
    throw new ModelIndexError(
      "COMPATIBILITY",
      "Derived dependencies, signature, scope or identity do not match the plan.",
    );
  return restored;
}

export function checkedModelIndex(
  handle: unknown,
  module?: ModelModuleSource,
): ModelIndexPlan {
  if (!module && compiled.has(handle as IndexHandle))
    return handle as ModelIndexPlan;
  try {
    if (!verifyIndexDigest(handle))
      throw new ModelIndexError(
        "COMPATIBILITY",
        "Invalid model index digest or non-serializable plan.",
      );
    return rehydrate(
      JSON.parse(canonicalJson(handle)) as ModelIndexPlan,
      module,
    );
  } catch (error) {
    if (error instanceof ModelIndexError) throw error;
    throw new ModelIndexError("COMPATIBILITY", "Malformed model index plan.");
  }
}

export function validateModelIndex(
  handle: unknown,
  module?: ModelModuleSource,
): asserts handle is ModelIndexPlan {
  checkedModelIndex(handle, module);
}

export function bindModelIndexProgram<H extends IndexHandle>(
  handle: H,
  programDigest: string,
): H & ModelIndexPlan {
  const plan = checkedModelIndex(handle);
  if (
    !plan.selector ||
    !/^sha256:[0-9a-f]{64}$/.test(programDigest) ||
    (plan.selector.programDigest &&
      plan.selector.programDigest !== programDigest)
  ) {
    throw new ModelIndexError(
      "REVISION",
      "Selector program does not match its checked declaration.",
    );
  }
  if (plan.selector.programDigest) return plan as H & ModelIndexPlan;
  const { planDigest: _, ...definition } = plan;
  return checkedModelIndex(
    sealIndexPlan({
      ...definition,
      selector: { ...plan.selector, programDigest },
    }),
  ) as H & ModelIndexPlan;
}

export function modelIndexOverlaps(
  indexes: Readonly<Record<string, IndexHandle>>,
): { shorter: string; longer: string }[] {
  const plans = Object.values(indexes)
    .map((plan) => checkedModelIndex(plan))
    .sort(
      (a, b) => a.key.length - b.key.length || compareCodeUnits(a.name, b.name),
    );
  const overlaps: { shorter: string; longer: string }[] = [];
  for (const [i, short] of plans.entries()) {
    if (!short.expressions) continue;
    const { name: shorter, planDigest: _, key, expressions, ...base } = short;
    for (const long of plans.slice(i + 1)) {
      if (!long.expressions) continue;
      const {
        name: longer,
        planDigest: __,
        key: all,
        expressions: extended,
        ...rest
      } = long;
      if (
        !equal(base, rest) ||
        !equal(key, all.slice(0, key.length)) ||
        !equal(expressions, extended.slice(0, key.length))
      )
        continue;
      if (extended.length !== key.length) {
        // An extra component can push a row or its encoded key over a byte
        // limit, even when it repeats the very same required field. Lists
        // also multiply that extra cost across an unknown number of rows.
        if (
          short.mode !== "document" ||
          short.limits?.bytes !== undefined ||
          short.limits?.keyBytes !== undefined ||
          [...all, ...Object.values(short.include)].some(
            ({ codec }) =>
              ![
                "int-v1",
                "float-v1",
                "enum-v1",
                "boolean-v1",
                "day-v1",
              ].includes(codec),
          )
        )
          continue;
      }
      const safe = extended
        .slice(key.length)
        .every(
          (extra, j) =>
            (extra.kind === "literal" || extra.kind === "reference") &&
            (!extra.field.nullable || all[key.length + j].nulls !== "skip"),
        );
      if (safe) overlaps.push({ shorter, longer });
    }
  }
  return overlaps;
}
