import {
  visitIndexFields,
  type IndexExpression,
  type IndexReference,
} from "../model/expressions.js";
import { fail, same } from "./checks.js";
import { isAmountColumn } from "./amount.js";
import type { Relations, Select, SourceBinding } from "./plan.js";

const money = /(?:Minor|MinorUnits)$/u;
const unitName = /(?:^(?:currency|unit)|Currency|Unit)(?:Code)?$/u;

function originalNames(binding: SourceBinding, name: string): string[] {
  if (binding.kind === "model" && Object.hasOwn(binding.columns, name)) {
    const fields: string[] = [];
    visitIndexFields(binding.columns[name], (ref) =>
      fields.push(ref.path[ref.path.length - 1]),
    );
    return fields;
  }
  if (binding.kind === "index" && Object.hasOwn(binding.columns, name)) {
    const field = binding.columns[name];
    if (field.part === "value") return [field.name];
    if (field.part === "key")
      return [binding.handle.key[field.index].name ?? name];
  }
  return [name];
}

function amountScale(
  ref: IndexReference,
  sources: Relations,
): number | undefined {
  const binding = sources[ref.alias][0];
  if (binding.kind !== "model") return;
  const column = binding.columns[ref.path[0]];
  if (isAmountColumn(column) && column.amount.part === "minor")
    return column.amount.scale;
}

function monetary(ref: IndexReference, sources: Relations): boolean {
  return (
    amountScale(ref, sources) !== undefined ||
    money.test(ref.path[0]) ||
    sources[ref.alias].some((binding) =>
      originalNames(binding, ref.path[0]).some((name) => money.test(name)),
    )
  );
}

function unitField(
  sources: Relations,
  ref: IndexReference,
  name: string,
): boolean {
  return sources[ref.alias].every((binding) => {
    if (binding.kind === "model") {
      const amount = binding.columns[ref.path[0]],
        unit = binding.columns[name];
      if (isAmountColumn(amount)) {
        return (
          amount.amount.part === "minor" &&
          isAmountColumn(unit) &&
          unit.amount.part === "unit" &&
          unit.amount.scale === amount.amount.scale &&
          unit.amount.onNull === amount.amount.onNull &&
          same(unit.path, amount.path)
        );
      }
      if (
        !Object.hasOwn(binding.columns, name) ||
        unit.kind !== "reference" ||
        isAmountColumn(unit)
      )
        return false;
    }
    return originalNames(binding, name).some((field) => unitName.test(field));
  });
}

function partitionKey(expression: IndexExpression): string | undefined {
  if (expression.kind === "reference")
    return expression.alias + "." + expression.path[0];
  if (expression.kind === "literal" && typeof expression.value === "string")
    return "=" + expression.value;
}

function equivalentKeys(
  query: Select,
  key: string,
  contributingAlias?: string,
): Set<string> {
  const edges = new Map<string, string[]>();
  function connect(a: string, b: string) {
    const list = edges.get(a);
    if (list) list.push(b);
    else edges.set(a, [b]);
  }
  function conjuncts(expr: IndexExpression) {
    if (expr.kind !== "operation") return;
    if (expr.op === "and") expr.args.forEach(conjuncts);
    if (expr.op !== "=") return;
    const [a, b] = expr.args.map(partitionKey);
    if (!a || !b) return;
    connect(a, b);
    connect(b, a);
  }
  for (const join of query.joins)
    if (join.kind === "inner" || join.alias === contributingAlias)
      conjuncts(join.on);
  if (query.where) conjuncts(query.where);
  const result = new Set([key]);
  for (const next of result)
    for (const value of edges.get(next) ?? []) result.add(value);
  return result;
}

function substitute(arm: Select, expression: IndexExpression): IndexExpression {
  if (expression.kind === "literal") return expression;
  if (expression.kind === "operation")
    return {
      ...expression,
      args: expression.args.map((arg) => substitute(arm, arg)),
    };
  const column = arm.select.find((item) => item.name === expression.path[0]);
  if (!column)
    fail(
      "GRAIN",
      "A derived unit or measure input has no matching arm column.",
      ["measures"],
    );
  return column.expression;
}

function prove(
  query: Select,
  sources: Relations,
  input: IndexExpression,
  unit: IndexExpression | undefined,
  path: readonly string[],
  scales: Set<number | undefined>,
): void {
  if (query.derived) {
    for (const arm of query.derived.arms) {
      if (arm.kind !== "select")
        fail("GRAIN", "A derived aggregate needs row arms.", path);
      prove(
        arm,
        sources,
        substitute(arm, input),
        unit && substitute(arm, unit),
        path,
        scales,
      );
    }
    return;
  }
  const references: IndexReference[] = [];
  visitIndexFields(input, (ref) => references.push(ref));
  const amounts = references.filter((ref) => monetary(ref, sources));
  if (!unit) {
    if (amounts.length)
      fail("GRAIN", "An amount in minor units needs a unit partition.", path);
    return;
  }
  const key = partitionKey(unit);
  if (!key)
    fail(
      "GRAIN",
      "Choose a unit field or a certified grouping constant.",
      path,
    );
  for (const ref of amounts) scales.add(amountScale(ref, sources));
  for (const ref of amounts.length ? amounts : references) {
    const { alias } = ref;
    const linked = equivalentKeys(
      query,
      key,
      input.kind === "reference" ? alias : undefined,
    );
    const proven = [...linked].some((candidate) => {
      if (!candidate.startsWith(alias + ".")) return false;
      return (
        !amounts.length ||
        unitField(sources, ref, candidate.slice(alias.length + 1))
      );
    });
    if (!proven)
      fail(
        "GRAIN",
        `The unit partition is not proven for source '${alias}'.`,
        path,
      );
  }
}

export function checkUnit(
  query: Select,
  sources: Relations,
  input: IndexExpression,
  unit: string | undefined,
  output: string | undefined,
): void {
  const path = ["measures", output ?? "", "unit"];
  const column = unit
    ? query.select.find((c) => c.name === unit)?.expression
    : undefined;
  if (
    unit &&
    (!column ||
      column.field.nullable ||
      !["text-v1", "enum-v1"].includes(column.field.codec) ||
      !query.groupBy.some((group) => same(column, group)))
  )
    fail(
      "GRAIN",
      `Unit '${unit}' must name a non-null text or enum grouping column.`,
      path,
    );
  const scales = new Set<number | undefined>();
  prove(query, sources, input, column, path, scales);
  if (scales.size > 1)
    fail(
      "GRAIN",
      "Use one consistent conversion scale for a monetary measure.",
      path,
    );
}
