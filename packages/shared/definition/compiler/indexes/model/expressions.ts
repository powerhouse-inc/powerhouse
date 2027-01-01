import { canonicalJson } from "../../../kernel/primitives.js";
import type { IndexField, IndexPath, IndexScalar } from "../contract.js";
import { normalizeIndexScalar } from "../values.js";
import {
  captureIndexExpression,
  type ExpressionDraft,
  type IndexExpression,
  type IndexReference,
  type ResolveIndexReference,
} from "./capture.js";
import { isList, ModelIndexError } from "./error.js";
import { sameDomain, scalarField } from "./fields.js";
import { calendarRelease, supportedCalendarZone } from "./calendar.js";

export type { IndexExpression, IndexReference } from "./capture.js";
export { evaluateIndexExpression } from "./operators.js";

export function visitIndexFields(
  expr: IndexExpression,
  visit: (ref: IndexReference) => void,
): void {
  if (expr.kind === "reference") visit(expr);
  if (expr.kind === "operation")
    expr.args.forEach((child) => visitIndexFields(child, visit));
}

function reject(message: string): never {
  throw new ModelIndexError("EXPRESSION", message);
}

function literal(value: IndexScalar, expected?: IndexField): IndexExpression {
  const type =
    typeof value === "number"
      ? Number.isInteger(value)
        ? "Int"
        : "Float"
      : typeof value === "boolean"
        ? "Boolean"
        : "String";
  const field = expected
    ? { ...expected, nullable: value === null }
    : scalarField(type, value === null);
  try {
    if (
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      (field.codec === "decimal-v1" || field.codec === "bigint-v1")
    ) {
      value =
        String(value) + (field.scale ? "." + "0".repeat(field.scale) : "");
    }
    return {
      kind: "literal",
      value: normalizeIndexScalar(field, value),
      field,
    };
  } catch {
    return reject(
      `Expected a ${field.type} literal within its declared domain.`,
    );
  }
}

function enumParameter(expr: IndexExpression) {
  return (
    expr.kind === "reference" &&
    expr.alias === "$params" &&
    expr.field.codec === "enum-v1"
  );
}

function unify(
  args: readonly ExpressionDraft[],
  expected?: IndexField,
  ordered = true,
): IndexExpression[] {
  const resolved = args.map((arg) =>
    arg.kind === "literal" ? undefined : infer(arg, expected),
  );
  const sample = args.find(
    (arg) => arg.kind === "literal" && arg.value !== null,
  );
  const source = resolved.find(
    (entry) => entry !== undefined && !enumParameter(entry),
  );
  const domain =
    source?.field.codec === "enum-v1"
      ? source.field
      : (expected ??
        resolved.find((entry) => entry !== undefined)?.field ??
        (sample?.kind === "literal" ? literal(sample.value).field : undefined));
  if (!domain)
    return reject("The expression needs an explicit scalar result descriptor.");
  return args.map((arg, i) => {
    const expression = resolved[i] ?? infer(arg, domain);
    if (
      enumParameter(expression) &&
      sameDomain(domain, expression.field, false)
    ) {
      return {
        ...expression,
        field: { ...expression.field, enumOrder: domain.enumOrder },
      };
    }
    if (!sameDomain(domain, expression.field, ordered)) {
      reject(
        `Incompatible domains ${domain.type} and ${expression.field.type}. Supply a common codec and enum order.`,
      );
    }
    return expression;
  });
}

function infer(input: ExpressionDraft, expected?: IndexField): IndexExpression {
  if (input.kind === "reference") return input;
  if (input.kind === "literal") return literal(input.value, expected);
  const { op, args } = input;
  function operation(
    field: IndexField,
    children: readonly IndexExpression[],
  ): IndexExpression {
    return {
      kind: "operation",
      op,
      version: 1,
      args: children,
      field,
      ...(op === "calendar_day" && { timeZoneDatabase: calendarRelease }),
    };
  }
  function arity(min: number, max = min): void {
    if (args.length < min || args.length > max)
      reject(`Invalid number of operands for ${op}.`);
  }
  function requireCodec(
    expr: IndexExpression,
    ...codecs: string[]
  ): IndexExpression {
    if (!codecs.includes(expr.field.codec))
      reject(`Invalid ${expr.field.type} argument to ${op}.`);
    return expr;
  }
  const bool = scalarField("Boolean");
  const text = scalarField("String");
  const nullable = (items: readonly IndexExpression[]) =>
    items.some((item) => item.field.nullable);
  switch (op) {
    case "case":
    case "coalesce": {
      const isCase = op === "case";
      arity(isCase ? 3 : 1, 4096);
      if (isCase && args.length % 2 === 0)
        reject("Expected complete case branches.");
      const branches = isCase
        ? args.filter((_, i) => i % 2 === 1 || i === args.length - 1)
        : args;
      const results = unify(branches, expected);
      const children = isCase
        ? args.map((arg, i) =>
            i % 2 === 0 && i < args.length - 1
              ? requireCodec(infer(arg, bool), "boolean-v1")
              : results[Math.floor(i / 2)],
          )
        : results;
      return operation(
        {
          ...results[0].field,
          nullable: isCase
            ? nullable(results)
            : results.every((x) => x.field.nullable),
        },
        children,
      );
    }
    case "not":
    case "and":
    case "or": {
      arity(op === "not" ? 1 : 2);
      const children = args.map((x) =>
        requireCodec(infer(x, bool), "boolean-v1"),
      );
      return operation({ ...bool, nullable: nullable(children) }, children);
    }
    case "is_missing": {
      arity(1);
      if (args[0].kind !== "reference")
        reject("is_missing requires a direct field reference.");
      return operation(bool, [infer(args[0])]);
    }
    case "is":
    case "is not": {
      arity(2);
      if (args[1].kind !== "literal" || args[1].value !== null)
        reject("Only is null and is not null are supported.");
      const left = infer(args[0]);
      return operation(bool, [left, literal(null, left.field)]);
    }
    case "in":
    case "not in":
    case "=":
    case "!=":
    case "<":
    case ">":
    case "<=":
    case ">=": {
      const membership = op === "in" || op === "not in";
      if (membership) arity(1, 4096);
      else arity(2);
      const children = unify(
        args,
        undefined,
        !membership && op !== "=" && op !== "!=",
      );
      return operation(
        { ...bool, nullable: children.length > 1 && nullable(children) },
        children,
      );
    }
    case "+":
    case "-":
    case "*":
    case "/": {
      arity(2);
      const children = unify(args, expected);
      const result = requireCodec(
        children[0],
        "int-v1",
        "float-v1",
        "decimal-v1",
      );
      if (op === "/" && result.field.codec !== "float-v1")
        reject("Use to_float or divide_decimal to choose a division domain.");
      return operation(
        { ...result.field, nullable: nullable(children) },
        children,
      );
    }
    case "lower":
    case "upper":
    case "trim":
    case "concat": {
      arity(1, op === "concat" ? 4096 : 1);
      const children = args.map((arg) =>
        requireCodec(infer(arg, text), "text-v1"),
      );
      return operation({ ...text, nullable: nullable(children) }, children);
    }
    case "year":
    case "calendar_day": {
      arity(op === "year" ? 1 : 2);
      const date = requireCodec(
        infer(args[0]),
        "date-v1",
        "datetime-v1",
        ...(op === "year" ? ["day-v1"] : []),
      );
      if (op === "year")
        return operation(scalarField("Int", date.field.nullable), [date]);
      const zone = infer(args[1], text);
      if (
        zone.kind !== "literal" ||
        typeof zone.value !== "string" ||
        !supportedCalendarZone(zone.value)
      )
        reject("calendar_day requires a constant supported time zone.");
      return operation(scalarField("CalendarDay", date.field.nullable), [
        date,
        zone,
      ]);
    }
    case "to_float": {
      arity(1);
      const arg = requireCodec(infer(args[0]), "int-v1");
      return operation(scalarField("Float", arg.field.nullable), [arg]);
    }
    case "to_decimal":
    case "divide_decimal": {
      const division = op === "divide_decimal";
      arity(division ? 5 : 3);
      const count = division ? 2 : 1;
      const children = args.map((arg) => infer(arg));
      for (const arg of children.slice(0, count))
        requireCodec(arg, "decimal-v1", "int-v1", "bigint-v1");
      const constant = (i: number) => {
        const arg = children[count + i];
        if (arg.kind !== "literal")
          return reject(
            "Decimal precision, scale and rounding must be constants.",
          );
        return arg.value;
      };
      const precision = constant(0);
      const scale = constant(1);
      if (
        typeof precision !== "number" ||
        !Number.isInteger(precision) ||
        precision < 1 ||
        precision > 1000 ||
        typeof scale !== "number" ||
        !Number.isInteger(scale) ||
        scale < 0 ||
        scale > precision ||
        (division && constant(2) !== "halfEven")
      )
        reject(
          "Expected precision 1..1000, scale 0..precision and halfEven rounding.",
        );
      return operation(
        {
          type: "Decimal",
          codec: "decimal-v1",
          nullable: nullable(children),
          precision,
          scale,
        },
        children,
      );
    }
    default:
      return reject(`Unsupported operation ${op}.`);
  }
}

function resolveExpression(
  draft: ExpressionDraft,
  expected?: IndexField,
): IndexExpression {
  const result = infer(draft, expected);
  if (
    expected &&
    (!sameDomain(result.field, expected, false) ||
      (!expected.nullable && result.field.nullable))
  ) {
    reject(
      `The expression cannot satisfy the declared ${expected.type} domain or null policy.`,
    );
  }
  return result;
}

export function compileIndexExpression(
  node: unknown,
  resolve: ResolveIndexReference,
  expected?: IndexField,
): IndexExpression {
  return resolveExpression(captureIndexExpression(node, resolve), expected);
}

export function validateIndexExpression(
  expression: IndexExpression,
  resolve: (alias: string, path: IndexPath, ref: IndexReference) => IndexField,
  expected?: IndexField,
): void {
  let remaining = 4096;
  function draft(expr: IndexExpression, depth: number): ExpressionDraft {
    if (depth > 96 || --remaining < 0)
      throw new ModelIndexError(
        "LIMIT",
        "Expression exceeds node or depth limit.",
      );
    switch (expr.kind) {
      case "reference": {
        if (
          typeof expr.alias !== "string" ||
          !isList(expr.path) ||
          expr.path.some((segment) => typeof segment !== "string")
        )
          reject("Invalid field binding.");
        return {
          kind: "reference",
          alias: expr.alias,
          path: expr.path,
          field: resolve(expr.alias, expr.path, expr),
          ...(expr.optional && { optional: expr.optional }),
        };
      }
      case "literal":
        return { kind: "literal", value: expr.value };
      case "operation": {
        if (typeof expr.op !== "string" || !isList(expr.args))
          reject("Invalid operation.");
        return {
          kind: "operation",
          op: expr.op,
          args: expr.args.map((arg) => draft(arg, depth + 1)),
        };
      }
      default:
        return reject("Unknown portable expression.");
    }
  }
  const rebuilt = resolveExpression(draft(expression, 0), expected);
  if (canonicalJson(rebuilt) !== canonicalJson(expression))
    reject(
      "Expression type, operands or operator version do not match the bound expression.",
    );
}
