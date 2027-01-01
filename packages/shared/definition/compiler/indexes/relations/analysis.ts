import { isHistoryBinding } from "../history/source.js";
import type { IndexHandle, IndexPath } from "../contract.js";
import {
  validateIndexExpression,
  type IndexExpression,
} from "../model/expressions.js";
import {
  havingMeasure,
  nullableFields,
  outputFields,
  probesFor,
  resolveField,
  type QueryContext,
} from "./adapter.js";
import { checkUnit } from "./units.js";
import { measureField } from "./aggregates.js";
import {
  checkKeys,
  checkName,
  compatible,
  fail,
  parameterField,
  object,
  isList,
  same,
} from "./checks.js";
import {
  grouped,
  type Fields,
  type FieldTable,
  type Grain,
  type QueryPlan,
  type Relations,
  type Select,
  type SourceBinding,
} from "./plan.js";

type Arm = NonNullable<IndexHandle["arms"]>[number];
interface AnalysisInput extends QueryContext {
  readonly sources: Relations;
  readonly key: readonly string[];
  readonly grain?: Grain;
  readonly cardinality: Readonly<Record<string, "one">>;
  readonly ranked: boolean;
}

export function grainAt(
  grain: Grain | undefined,
  arm: number,
): readonly string[] | undefined {
  return grain && "arms" in grain ? grain.arms[arm] : grain;
}

function checkGrain(
  grain: readonly string[] | undefined,
  select: Select,
  sources: Relations,
): void {
  const aliases = [select.from, ...select.joins.map((j) => j.alias)];
  const many = select.joins.find((join) => {
    const binding = sources[join.alias][0];
    const columns = join.probes.map((p) => p.column);
    if (binding.kind === "drive-folder") return !columns.includes("nodeId");
    if (isHistoryBinding(binding))
      return !columns.includes("$id") || !columns.includes("$itemId");
    return (
      !columns.includes("$id") ||
      (binding.kind === "index" &&
        binding.handle.mode !== "document" &&
        !(binding.handle.mode === "item" && columns.includes("$itemId")))
    );
  });
  if (!grain) {
    if (many)
      fail(
        "GRAIN",
        `Join '${many.alias}' can multiply contributions. Declare a grain.`,
        ["grain"],
      );
    return;
  }
  if (
    !Array.isArray(grain) ||
    !grain.length ||
    new Set(grain).size !== grain.length
  )
    fail("GRAIN", "Declare a nonempty tuple of distinct identities.", [
      "grain",
    ]);
  for (const name of grain) {
    const [alias, column, ...rest] =
      typeof name === "string" ? name.split(".") : [];
    if (rest.length || !aliases.includes(alias))
      fail("GRAIN", `Unbound grain '${name}'.`, ["grain"]);
    const source = sources[alias][0];
    const required =
      source.kind === "drive-folder"
        ? ["nodeId"]
        : isHistoryBinding(source) ||
            (source.kind === "index" && source.handle.mode === "item")
          ? ["$id", "$itemId"]
          : ["$id"];
    if (
      !required.includes(column) ||
      !required.every((k) => grain.includes(`${alias}.${k}`))
    )
      fail("GRAIN", `Use the complete identity of '${alias}'.`, ["grain"]);
  }
}

function checkGrouped(expr: IndexExpression, query: Select): void {
  if (query.groupBy.some((g) => same(g, expr))) return;
  if (
    expr.kind === "reference" &&
    !["$aggregate", "$params"].includes(expr.alias)
  )
    fail("GRAIN", "An ungrouped scalar cannot contribute a group result.");
  if (expr.kind !== "operation") return;
  // A null group can contain both absent fields and explicit nulls.
  const input = expr.args[0];
  if (
    expr.op === "is_missing" &&
    input.kind === "reference" &&
    input.field.nullable &&
    !["$aggregate", "$params"].includes(input.alias)
  ) {
    fail(
      "GRAIN",
      "Group by is_missing itself or filter before grouping. A nullable group key does not preserve field presence.",
    );
  }
  expr.args.forEach((arg) => checkGrouped(arg, query));
}

function checkParameters(
  expr: IndexExpression,
  context: QueryContext,
  list = false,
): void {
  if (
    expr.kind === "reference" &&
    expr.alias === "$params" &&
    context.parameters[expr.path[0]]?.maxItems &&
    !list
  )
    fail(
      "INPUT",
      "A list parameter may only be the right side of in or not in.",
      ["parameters", expr.path[0]],
    );
  if (expr.kind === "operation")
    expr.args.forEach((arg, i) =>
      checkParameters(
        arg,
        context,
        (expr.op === "in" || expr.op === "not in") &&
          expr.args.length === 2 &&
          i === 1,
      ),
    );
}

function needsAbsenceProof(expr: IndexExpression, positive = true): boolean {
  if (expr.kind === "reference") return expr.alias === "$exists" && !positive;
  if (expr.kind === "literal") return false;
  return expr.args.some((arg) =>
    needsAbsenceProof(arg, positive && (expr.op === "and" || expr.op === "or")),
  );
}

function scalarIdentity(binding: SourceBinding, alias: string): Arm {
  if (binding.kind === "drive-folder") return { mode: "folder", alias };
  const itemId =
    binding.kind === "index"
      ? binding.handle.itemId
      : isHistoryBinding(binding)
        ? { type: "String", codec: "text-v1", nullable: false }
        : undefined;
  return { mode: "row", alias, ...(itemId && { itemId }) };
}

export function analyzeQuery(plan: QueryPlan, ctx: AnalysisInput) {
  const used = new Map<string, Set<string>>();
  const joined = new Set<string>();
  const measures = new Set<string>();
  const parameters = new Set<string>();
  let requiresComplete = ctx.ranked;
  let requiresStrict = ctx.ranked;
  let grains = 0;
  function markSource(alias: string) {
    if (!Object.hasOwn(ctx.tables, alias))
      fail("SOURCE", `Missing source '${alias}'.`, ["sources", alias]);
    if (isHistoryBinding(ctx.sources[alias][0]))
      requiresComplete = requiresStrict = true;
    if (!used.has(alias)) used.set(alias, new Set());
  }
  type Role = "result" | "derived" | "exists";
  function analyzeSelect(
    query: Select,
    role: Role,
    outer: FieldTable = {},
    distinctUnion = false,
  ): Arm {
    checkKeys(query, [
      "kind",
      "from",
      "select",
      "joins",
      "where",
      "having",
      "groupBy",
      "distinct",
      "derived",
      "aggregates",
      "exists",
      "probes",
    ]);
    if (
      !Object.is(query.kind, "select") ||
      typeof query.distinct !== "boolean" ||
      ![
        query.joins,
        query.groupBy,
        query.aggregates,
        query.exists,
        query.probes,
        query.select,
      ].every(Array.isArray)
    )
      fail("EXPRESSION", "Malformed select.");
    const aggregate = grouped(query);
    if (
      role !== "result" &&
      (query.distinct || query.derived || aggregate || query.having)
    )
      fail(
        "SOURCE",
        "Only row projections can feed a derived union or existence probe.",
      );
    if (role !== "exists" && !query.select.length)
      fail("EXPRESSION", "Select at least one explicit column.");
    if (query.having && !aggregate)
      fail("GRAIN", "having requires an aggregate or groupBy.");
    if (aggregate) requiresComplete = true;
    if (query.having) requiresStrict = true;

    const root = query.from;
    checkName(root, ["sources", root]);
    const visible: Record<string, Fields> = { ...outer };
    if (Object.hasOwn(visible, root))
      fail("SOURCE", `Alias '${root}' shadows an enclosing source.`);
    if (query.derived) {
      if (
        !aggregate ||
        query.derived.kind !== "unionAll" ||
        query.joins.length ||
        Object.hasOwn(ctx.tables, root)
      )
        fail(
          "SOURCE",
          "Use a named unionAll of individual rows only as an aggregate input.",
        );
      analyzeSet(query.derived, "derived");
      visible[root] = outputFields(query.derived);
    } else {
      markSource(root);
      visible[root] = ctx.tables[root];
    }
    const existentialUses = new Set<number>();
    const aggregateUses = new Set<number>();
    type Stage = "predicate" | "groupBy" | "measure" | "select" | "having";
    function check(expr: IndexExpression, stage: Stage, output?: string): void {
      const predicate = stage === "predicate" || stage === "having";
      validateIndexExpression(
        expr,
        (alias: string, path: IndexPath, ref) => {
          if (path.length !== 1 || ref.optional)
            fail(
              "SOURCE",
              "A virtual relation column has exactly one segment.",
            );
          const name = path[0];
          if (alias === "$params") {
            parameters.add(name);
            return parameterField(ctx.parameters, name, predicate);
          }
          const index = Number(name);
          if (
            alias === "$aggregate" &&
            String(index) === name &&
            query.aggregates[index] &&
            (stage === "select" || stage === "having")
          ) {
            if (stage === "having")
              havingMeasure(query.aggregates, query.aggregates[index]);
            aggregateUses.add(index);
            return query.aggregates[index].field;
          }
          if (
            alias === "$exists" &&
            String(index) === name &&
            query.exists[index] &&
            stage === "predicate"
          ) {
            if (existentialUses.has(index))
              fail(
                "EXPRESSION",
                "A correlated predicate cannot escape its lexical binding.",
              );
            analyzeSelect(query.exists[index], "exists", visible);
            existentialUses.add(index);
            return { type: "Boolean", codec: "boolean-v1", nullable: false };
          }
          const field = resolveField(visible, alias, name);
          used.get(alias)?.add(name);
          return field;
        },
        output && role === "result" ? ctx.result[output] : undefined,
      );
      if (predicate && expr.field.codec !== "boolean-v1")
        fail("EXPRESSION", "Expected a Boolean predicate.");
      checkParameters(expr, ctx);
      if (predicate && needsAbsenceProof(expr))
        requiresComplete = requiresStrict = true;
      if (aggregate && (stage === "select" || stage === "having"))
        checkGrouped(expr, query);
    }

    for (const join of query.joins) {
      checkKeys(join, ["alias", "kind", "on", "probes"]);
      if (
        !["left", "inner"].includes(join.kind) ||
        Object.hasOwn(visible, join.alias)
      )
        fail("SOURCE", "Unsupported join or repeated source alias.");
      markSource(join.alias);
      joined.add(join.alias);
      const preceding = { ...visible };
      visible[join.alias] = ctx.tables[join.alias];
      check(join.on, "predicate");
      if (
        !join.probes.length ||
        !same(join.probes, probesFor(join.on, join.alias, preceding))
      )
        fail("SOURCE", "Missing indexed join correlation.");
      if (join.kind === "left") {
        visible[join.alias] = nullableFields(visible[join.alias]);
        requiresComplete = requiresStrict = true;
      }
    }
    if (query.where) check(query.where, "predicate");
    if (
      !same(query.probes, probesFor(query.where, root, outer)) ||
      (role === "exists" && !query.probes.length)
    )
      fail(
        "SOURCE",
        "An exists subquery needs an indexed equality correlation to its parent.",
      );
    if (existentialUses.size !== query.exists.length)
      fail("SOURCE", "Unbound existence subquery.");
    for (const group of query.groupBy) check(group, "groupBy");
    for (const [index, agg] of query.aggregates.entries()) {
      checkKeys(agg, ["fn", "input", "tuple", "distinct", "output", "field"]);
      if (
        typeof agg.distinct !== "boolean" ||
        (agg.tuple &&
          (agg.fn !== "count" ||
            !agg.distinct ||
            agg.input ||
            agg.tuple.length < 2)) ||
        (!agg.input && !agg.tuple && (agg.fn !== "count" || agg.distinct))
      )
        fail("EXPRESSION", "Invalid aggregate operands.");
      if (agg.input) check(agg.input, "measure");
      if (agg.tuple) for (const item of agg.tuple) check(item, "measure");
      if (agg.output !== undefined) {
        const selection = query.select.find(
          (s) => s.name === agg.output,
        )?.expression;
        if (
          selection?.kind !== "reference" ||
          selection.alias !== "$aggregate" ||
          selection.path[0] !== String(index)
        )
          fail(
            "GRAIN",
            "An aggregate override must refer to its selected alias.",
          );
        if (
          agg.input?.field.codec === "float-v1" &&
          (agg.fn === "avg" || agg.fn === "sum") &&
          !Object.hasOwn(ctx.result, agg.output)
        )
          fail(
            "INPUT",
            "Declare a Float result descriptor for floating sums and averages.",
            ["result", agg.output],
          );
        measures.add(agg.output);
      }
      const options = agg.output ? ctx.measures[agg.output] : undefined;
      const expected = measureField(
        agg.fn,
        agg.input?.field,
        query.groupBy.length > 0,
        options,
      );
      if (!same(expected, agg.field))
        fail(
          "GRAIN",
          "The measure codec disagrees with the input and grouping.",
        );
      if (agg.input && agg.fn !== "count")
        checkUnit(query, ctx.sources, agg.input, options?.unit, agg.output);
    }
    const aliases = new Set<string>();
    for (const item of query.select) {
      checkKeys(item, ["name", "expression"]);
      if (item.name !== "$id" && item.name !== "$itemId")
        checkName(item.name, ["query", "select", item.name]);
      if (aliases.has(item.name))
        fail("NAME", `Duplicate output '${item.name}'.`, [
          "query",
          "select",
          item.name,
        ]);
      aliases.add(item.name);
      check(item.expression, "select", item.name);
    }
    if (query.having) check(query.having, "having");
    if (aggregateUses.size !== query.aggregates.length)
      fail("GRAIN", "Unused aggregate.");
    if (role === "result" && aggregate) {
      const dimensions = query.groupBy.map(
        (group) => query.select.find((s) => same(s.expression, group))?.name,
      );
      if (
        dimensions.some((d) => !d) ||
        (!query.distinct &&
          !distinctUnion &&
          (dimensions.length !== ctx.key.length ||
            ctx.key.some((k) => !dimensions.includes(k))))
      )
        fail(
          "GRAIN",
          "Select every grouping dimension and use the full group key.",
        );
    }
    if (!query.derived && (aggregate || role === "derived")) {
      checkGrain(grainAt(ctx.grain, grains), query, ctx.sources);
      grains++;
    }
    if (role === "result" && !ctx.ranked && !ctx.key.length && !aggregate)
      fail("ORDER", "Only an ungrouped aggregate may use an empty key.", [
        "key",
      ]);
    if (query.distinct) {
      if (ctx.key.length !== query.select.length)
        fail("ORDER", "Use every selected alias for a distinct key.", ["key"]);
      return { mode: "distinct" };
    }
    return aggregate
      ? { mode: "group" }
      : scalarIdentity(ctx.sources[root][0], root);
  }
  function analyzeSet(
    query: QueryPlan,
    role: "result" | "derived",
    roots = new Set<string>(),
    distinctUnion = false,
  ): Arm[] {
    if (query.kind === "select")
      return [analyzeSelect(query, role, {}, distinctUnion)];
    checkKeys(query, ["kind", "arms"]);
    if (
      !["union", "unionAll"].includes(query.kind) ||
      !isList(query.arms) ||
      query.arms.length < 2
    )
      fail("EXPRESSION", "Invalid set operation.");
    let signature: Fields | undefined;
    const arms: Arm[] = [];
    for (const child of query.arms) {
      if (
        child.kind === query.kind ||
        (role === "derived" && child.kind !== "select")
      )
        fail("EXPRESSION", "Invalid nested set boundary.");
      if (child.kind === "select" && !child.derived) {
        if (roots.has(child.from))
          fail("SOURCE", "Use a separate source alias for each union arm.");
        roots.add(child.from);
      }
      arms.push(
        ...analyzeSet(
          child,
          role,
          roots,
          distinctUnion || query.kind === "union",
        ),
      );
      const fields = outputFields(child);
      if (
        signature &&
        (!same(Object.keys(fields), Object.keys(signature)) ||
          Object.keys(fields).some(
            (name) => !compatible(fields[name], signature![name]),
          ))
      )
        fail(
          "SOURCE",
          "Union arms need the same ordered output names, nullability and compatible codecs.",
        );
      signature = fields;
    }
    if (query.kind === "union") {
      if (ctx.key.length !== Object.keys(signature!).length)
        fail("ORDER", "A union key must contain every selected column.", [
          "key",
        ]);
      return [{ mode: "distinct" }];
    }
    return arms;
  }

  const arms = analyzeSet(plan, "result");
  if (ctx.grain !== undefined) {
    if (
      !grains ||
      !(Array.isArray(ctx.grain) || (object(ctx.grain) && "arms" in ctx.grain))
    )
      fail("GRAIN", "A grain requires a reduction.", ["grain"]);
    if ("arms" in ctx.grain) {
      checkKeys(ctx.grain, ["arms"], ["grain"], "GRAIN");
      if (!Array.isArray(ctx.grain.arms) || ctx.grain.arms.length !== grains)
        fail("GRAIN", "Declare one grain per union arm.", ["grain"]);
    } else if (grains > 1)
      fail("GRAIN", "Use grain.arms for a union.", ["grain"]);
  }
  for (const [alias, rule] of Object.entries(ctx.cardinality)) {
    if (!joined.has(alias) || !Object.is(rule, "one"))
      fail("GRAIN", `Invalid cardinality for '${alias}'.`, [
        "cardinality",
        alias,
      ]);
    requiresComplete = requiresStrict = true;
  }
  for (const name of Object.keys(ctx.measures))
    if (!measures.has(name))
      fail("GRAIN", `Missing measure '${name}'.`, ["measures", name]);
  for (const name of Object.keys(ctx.parameters))
    if (!parameters.has(name))
      fail("INPUT", `Unused parameter '${name}'.`, ["parameters", name]);
  for (const name of Object.keys(ctx.tables))
    if (!used.has(name))
      fail("SOURCE", `Unused source '${name}'.`, ["sources", name]);
  const columns = Object.fromEntries(
    [...used].map(([alias, names]) => [alias, [...names].sort()]),
  );
  return { arms, columns, requiresComplete, requiresStrict };
}
