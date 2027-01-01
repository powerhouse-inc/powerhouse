import { NOOP_QUERY_EXECUTOR, QueryCreator, expressionBuilder } from "kysely";
import type { IndexField } from "../contract.js";
import {
  compileIndexExpression,
  type IndexExpression,
} from "../model/expressions.js";
import { measureField } from "./aggregates.js";
import {
  checkKeys,
  checkName,
  checkTree,
  fail,
  parameterField,
  object,
  same,
} from "./checks.js";
import {
  firstArm,
  type Aggregate,
  type Fields,
  type FieldTable,
  type Join,
  type Measure,
  type Parameters,
  type Probe,
  type QueryPlan,
  type Select,
  type SetPlan,
} from "./plan.js";

export interface QueryContext {
  readonly tables: FieldTable;
  readonly parameters: Parameters;
  readonly measures: Readonly<Record<string, Measure>>;
  readonly result: Fields;
}

function node(
  value: unknown,
  kind: string,
  ...keys: string[]
): Record<string, unknown> {
  if (!object(value) || value.kind !== kind) {
    fail(
      "EXPRESSION",
      `Expected ${kind}, received ${String(object(value) ? value.kind : typeof value)}.`,
    );
  }
  checkKeys(value, ["kind", ...keys]);
  return value;
}

function list(value: unknown): readonly unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value))
    fail("EXPRESSION", "Expected a list of query expressions.");
  return value;
}
function identifier(value: unknown): string {
  const { name } = node(value, "IdentifierNode", "name");
  if (typeof name !== "string" || name.length === 0)
    fail("SOURCE", "Use a static, nonempty alias.");
  return name;
}
function table(value: unknown): string {
  return identifier(
    node(
      node(value, "TableNode", "table").table,
      "SchemableIdentifierNode",
      "identifier",
    ).identifier,
  );
}

function synthetic(table: string, index: number) {
  return expressionBuilder<Record<string, Record<string, unknown>>, string>()
    .ref(`${table}.${index}`)
    .toOperationNode();
}

function queryNode(
  query: (input: never) => unknown,
  parameters: Parameters,
): unknown {
  const creator = new QueryCreator<Record<string, Record<string, unknown>>>({
    executor: NOOP_QUERY_EXECUTOR,
  });
  const allowed = new Set([
    "where",
    "whereRef",
    "select",
    "innerJoin",
    "leftJoin",
    "distinct",
    "union",
    "unionAll",
    "groupBy",
    "having",
    "havingRef",
    "as",
    "toOperationNode",
  ]);
  const builders = new WeakSet<object>();
  function restrict(target: object): object {
    const builder = new Proxy(target, {
      get(obj, key) {
        if (typeof key === "symbol") return undefined;
        if (key === "then") return undefined;
        if (!allowed.has(key))
          fail("EXPRESSION", `Unsupported query method '${key}'.`);
        return (...args: unknown[]) => {
          const method = Reflect.get(obj, key) as (
            ...params: unknown[]
          ) => unknown;
          const result = Reflect.apply(method, obj, args);
          if (key === "as" || key === "toOperationNode") return result;
          return restrict(result as object);
        };
      },
    });
    builders.add(builder);
    return builder;
  }
  const db = Object.freeze({
    selectFrom: (source: string) => restrict(creator.selectFrom(source)),
  });
  const eb = expressionBuilder<
    Record<string, Record<string, unknown>>,
    string
  >();
  const params = Object.freeze(
    Object.fromEntries(
      Object.entries(parameters).map(([name, field]) => {
        const ref = eb.ref(`$params.${name}`);
        return [name, field.maxItems ? [ref] : ref];
      }),
    ),
  );
  if (typeof query !== "function")
    fail("EXPRESSION", "Expected a synchronous query callback.");
  const result = query({ db, params } as never);
  if (!result || typeof result !== "object" || !builders.has(result))
    fail(
      "EXPRESSION",
      "Return a synchronous select builder created with db.selectFrom().",
    );
  const tree = (result as { toOperationNode(): unknown }).toOperationNode();
  checkTree(tree);
  return tree;
}

export function outputFields(plan: QueryPlan): Fields {
  return Object.fromEntries(
    firstArm(plan).select.map((s) => [s.name, s.expression.field]),
  );
}

const totalOperations = new Set([
  "=",
  "!=",
  "<>",
  "<",
  "<=",
  ">",
  ">=",
  "is",
  "is not",
  "is_missing",
  "in",
  "not in",
  "and",
  "or",
  "not",
  "case",
  "coalesce",
]);

function total(expr: IndexExpression): boolean {
  if (expr.kind === "literal") return true;
  if (expr.kind === "reference")
    return expr.alias !== "$exists" && expr.alias !== "$aggregate";
  return totalOperations.has(expr.op) && expr.args.every(total);
}

export function probesFor(
  expr: IndexExpression | undefined,
  alias: string,
  outer: FieldTable,
): Probe[] {
  if (!expr) return [];
  const terms: IndexExpression[] = [];
  function ordered(term: IndexExpression) {
    if (term.kind === "operation" && term.op === "and")
      term.args.forEach(ordered);
    else terms.push(term);
  }
  ordered(expr);
  const firstEffect = terms.findIndex((term) => !total(term));
  const result: Probe[] = [];
  for (const [i, term] of terms.entries()) {
    if (i === firstEffect) break;
    if (term.kind !== "operation" || term.op !== "=") continue;
    const [a, b] = term.args;
    if (a.kind !== "reference" || b.kind !== "reference") continue;
    if (firstEffect !== -1 && (a.field.nullable || b.field.nullable)) continue;
    const [inner, other] = a.alias === alias ? [a, b] : [b, a];
    if (inner.alias === alias && Object.hasOwn(outer, other.alias))
      result.push({
        column: inner.path[0],
        outer: { alias: other.alias, name: other.path[0] },
      });
  }
  return result;
}

export function nullableFields(fields: Fields): Fields {
  return Object.fromEntries(
    Object.entries(fields).map(([name, f]) => [name, { ...f, nullable: true }]),
  );
}

export function resolveField(
  tables: FieldTable,
  alias: string,
  name: string,
): IndexField {
  if (!Object.hasOwn(tables, alias))
    fail("SOURCE", `Unbound alias '${alias}'.`, ["sources", alias]);
  if (!Object.hasOwn(tables[alias], name))
    fail("PATH", `No column '${alias}.${name}'.`, ["sources", alias, name]);
  return tables[alias][name];
}

type Boundary = "result" | "exists" | "derived";
type Position = "where" | "on" | "group" | "select" | "having" | "measure";
export function havingMeasure(
  aggregates: readonly Aggregate[],
  call: Omit<Aggregate, "field" | "output">,
) {
  let found = -1;
  for (const [index, measure] of aggregates.entries()) {
    if (
      measure.fn !== call.fn ||
      measure.distinct !== call.distinct ||
      !same(measure.input ?? null, call.input ?? null) ||
      !same(measure.tuple ?? null, call.tuple ?? null)
    )
      continue;
    if (found < 0) found = index;
    else if (!same(aggregates[found].field, measure.field))
      fail(
        "GRAIN",
        "This having expression matches measures with different output types or rounding. Select one encoding for this calculation.",
        ["query", "having"],
      );
  }
  return found;
}

function lowerSelect(
  raw: unknown,
  context: QueryContext,
  boundary: Boundary,
  outer: FieldTable = {},
): QueryPlan {
  const data = node(
    raw,
    "SelectQueryNode",
    "from",
    "joins",
    "selections",
    "where",
    "groupBy",
    "having",
    "frontModifiers",
    "setOperations",
  );
  const froms = list(node(data.from, "FromNode", "froms").froms);
  if (froms.length !== 1)
    fail("SOURCE", "Use a single root and indexed equality joins.");
  const input = froms[0];
  const visible: Record<string, Fields> = { ...outer };
  let derived: SetPlan | undefined;
  let from: string;
  if (object(input) && input.kind === "AliasNode") {
    const source = node(input, "AliasNode", "node", "alias");
    from = identifier(source.alias);
    checkName(from);
    const inner = lowerSelect(source.node, context, "derived");
    if (
      boundary !== "result" ||
      inner.kind !== "unionAll" ||
      Object.hasOwn(context.tables, from)
    )
      fail(
        "SOURCE",
        "Name a distinct unionAll of row contributions as an aggregate source.",
      );
    derived = inner;
    visible[from] = outputFields(inner);
  } else {
    from = table(input);
    if (!Object.hasOwn(context.tables, from) || Object.hasOwn(visible, from))
      fail("SOURCE", `Missing or repeated alias '${from}'.`);
    visible[from] = context.tables[from];
  }
  const exists: Select[] = [];
  const aggregates: Aggregate[] = [];
  const joins: Join[] = [];
  const groupBy: IndexExpression[] = [];
  function compile(
    value: unknown,
    position: Position,
    output?: string,
  ): IndexExpression {
    const filter =
      position === "on" || position === "where" || position === "having";
    function replace(raw: unknown, root = false): unknown {
      if (Array.isArray(raw)) return raw.map((entry) => replace(entry));
      if (!object(raw)) return raw;
      if (raw.kind === "AggregateFunctionNode") {
        if (position !== "select" && position !== "having")
          fail("EXPRESSION", "An aggregate belongs in select or having.");
        const agg = node(
          raw,
          "AggregateFunctionNode",
          "func",
          "aggregated",
          "distinct",
        );
        const fn = agg.func as Aggregate["fn"];
        const args = list(agg.aggregated);
        if (
          args.length !== 1 ||
          (agg.distinct !== undefined && typeof agg.distinct !== "boolean")
        )
          fail("EXPRESSION", "Expected one aggregate argument.");
        const arg = args[0];
        let input: IndexExpression | undefined;
        let tuple: IndexExpression[] | undefined;
        if (object(arg) && arg.kind === "SelectionNode") {
          node(
            node(arg, "SelectionNode", "selection").selection,
            "SelectAllNode",
          );
          if (fn !== "count" || agg.distinct)
            fail("EXPRESSION", "Only countAll() may omit its operand.");
        } else if (object(arg) && arg.kind === "TupleNode") {
          tuple = list(node(arg, "TupleNode", "values").values).map((x) =>
            compile(x, "measure"),
          );
          if (fn !== "count" || !agg.distinct || tuple.length < 2)
            fail("EXPRESSION", "Use a tuple only in a distinct count.");
        } else input = compile(arg, "measure");
        const distinct = agg.distinct === true;
        if (position === "having") {
          const previous = havingMeasure(aggregates, {
            fn,
            distinct,
            input,
            tuple,
          });
          if (previous >= 0) return synthetic("$aggregate", previous);
        }
        const name = root && boundary === "result" ? output : undefined;
        const field = measureField(
          fn,
          input?.field,
          groupBy.length > 0,
          name ? context.measures[name] : undefined,
        );
        const index =
          aggregates.push({
            fn,
            distinct,
            field,
            ...(name && { output: name }),
            ...(input && { input }),
            ...(tuple && { tuple }),
          }) - 1;
        return synthetic("$aggregate", index);
      }
      if (
        raw.kind === "UnaryOperationNode" &&
        object(raw.operator) &&
        raw.operator.operator === "exists"
      ) {
        if (!filter || position === "having")
          fail("EXPRESSION", "Use correlated exists in a row predicate.");
        node(raw, "UnaryOperationNode", "operator", "operand");
        node(raw.operator, "OperatorNode", "operator");
        const sub = lowerSelect(raw.operand, context, "exists", visible);
        if (sub.kind !== "select")
          fail("SOURCE", "A correlated exists requires one bound select.");
        return synthetic("$exists", exists.push(sub) - 1);
      }
      return Object.fromEntries(
        Object.entries(raw).map(([key, child]) => [key, replace(child)]),
      );
    }
    const expected =
      output && boundary === "result" ? context.result[output] : undefined;
    const expr = compileIndexExpression(
      replace(value, true),
      (table, name) => {
        const alias = table ?? from;
        if (
          !table &&
          ((Object.keys(context.tables).length > 1 && !derived) ||
            Object.keys(visible).length > 1)
        )
          fail("SOURCE", `Qualify '${name}' with its source alias.`);
        let field: IndexField;
        if (alias === "$params")
          field = parameterField(context.parameters, name, filter);
        else if (alias === "$aggregate" && aggregates[Number(name)])
          field = aggregates[Number(name)].field;
        else if (alias === "$exists" && exists[Number(name)])
          field = { type: "Boolean", codec: "boolean-v1", nullable: false };
        else field = resolveField(visible, alias, name);
        return { alias, path: [name], field };
      },
      expected,
    );
    if (filter && expr.field.codec !== "boolean-v1")
      fail("EXPRESSION", "A predicate must return a Boolean.");
    return expr;
  }

  for (const rawJoin of list(data.joins)) {
    const entry = node(rawJoin, "JoinNode", "joinType", "table", "on");
    if (entry.joinType !== "InnerJoin" && entry.joinType !== "LeftJoin")
      fail("EXPRESSION", "Use an inner or left join.");
    const alias = table(entry.table);
    if (!Object.hasOwn(context.tables, alias) || Object.hasOwn(visible, alias))
      fail("SOURCE", `Missing or repeated alias '${alias}'.`);
    const preceding = { ...visible };
    visible[alias] = context.tables[alias];
    const on = compile(node(entry.on, "OnNode", "on").on, "on");
    const probes = probesFor(on, alias, preceding);
    if (!probes.length)
      fail(
        "SOURCE",
        `Join '${alias}' needs an indexed equality to a preceding source. Put a non-null correlation before calculations that may fail.`,
      );
    const kind = entry.joinType === "LeftJoin" ? "left" : "inner";
    joins.push({ alias, kind, on, probes });
    if (kind === "left") visible[alias] = nullableFields(visible[alias]);
  }
  const where =
    data.where !== undefined
      ? compile(node(data.where, "WhereNode", "where").where, "where")
      : undefined;
  if (data.groupBy !== undefined) {
    for (const item of list(node(data.groupBy, "GroupByNode", "items").items))
      groupBy.push(
        compile(node(item, "GroupByItemNode", "groupBy").groupBy, "group"),
      );
    if (!groupBy.length) fail("GRAIN", "groupBy needs at least one dimension.");
  }
  const select = list(data.selections).map((entry) => {
    const selection = node(entry, "SelectionNode", "selection").selection;
    if (object(selection) && selection.kind === "AliasNode") {
      const aliased = node(selection, "AliasNode", "node", "alias");
      const name = identifier(aliased.alias);
      checkName(name);
      return { name, expression: compile(aliased.node, "select", name) };
    }
    const col = node(selection, "ReferenceNode", "column", "table").column;
    const name = identifier(node(col, "ColumnNode", "column").column);
    return { name, expression: compile(selection, "select", name) };
  });
  const having =
    data.having !== undefined
      ? compile(node(data.having, "HavingNode", "having").having, "having")
      : undefined;
  const modifiers = list(data.frontModifiers);
  if (modifiers.length) {
    const modifier = node(modifiers[0], "SelectModifierNode", "modifier", "of");
    if (
      modifiers.length > 1 ||
      modifier.modifier !== "Distinct" ||
      modifier.of !== undefined
    )
      fail("EXPRESSION", "Unsupported select modifier.");
  }
  const probes = probesFor(where, from, outer);
  let current: QueryPlan = {
    kind: "select",
    from,
    select,
    joins,
    groupBy,
    aggregates,
    exists,
    probes,
    distinct: !!modifiers.length,
    ...(derived && { derived }),
    ...(where && { where }),
    ...(having && { having }),
  };
  for (const set of list(data.setOperations)) {
    const op = node(set, "SetOperationNode", "operator", "all", "expression");
    if (op.operator !== "union" || typeof op.all !== "boolean")
      fail("EXPRESSION", "Use union or unionAll.");
    const rhs = lowerSelect(op.expression, context, boundary, outer);
    const kind = op.all ? "unionAll" : "union";
    const arms: QueryPlan[] = [];
    for (const part of [current, rhs] as QueryPlan[]) {
      if (part.kind === kind) arms.push(...part.arms);
      else arms.push(part);
    }
    current = { kind, arms };
  }
  return current;
}

export function compileQuery(
  query: (input: never) => unknown,
  context: QueryContext,
): QueryPlan {
  return lowerSelect(queryNode(query, context.parameters), context, "result");
}
