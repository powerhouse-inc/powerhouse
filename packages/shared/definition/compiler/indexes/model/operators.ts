import type { IndexField, IndexPath, IndexScalar } from "../contract.js";
import { compareIndexValues, normalizeIndexScalar } from "../values.js";
import { ModelIndexError } from "./error.js";
import { indexLowercase, indexUppercase } from "./unicode.js";
import type { IndexExpression, IndexReference } from "./capture.js";

import { calendarDay, calendarRelease } from "./calendar.js";

export class IndexExpressionOverflow extends ModelIndexError {
  constructor(message: string) {
    super("EXPRESSION", message);
  }
}

function failure(message: string): never {
  throw new ModelIndexError("EXPRESSION", message);
}

function divide(
  numerator: bigint,
  denominator: bigint,
  round: boolean,
): bigint {
  if (denominator === 0n) return failure("Division by zero.");
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n) return quotient;
  if (!round) return failure("Lossy decimal conversion or arithmetic.");
  const absolute = (n: bigint) => (n < 0n ? -n : n);
  const distance = absolute(remainder) * 2n - absolute(denominator);
  if (distance < 0n || (distance === 0n && quotient % 2n === 0n))
    return quotient;
  return quotient + (numerator < 0n === denominator < 0n ? 1n : -1n);
}

function decimal(
  op: string,
  operands: readonly IndexExpression[],
  values: readonly IndexScalar[],
  field: IndexField,
): string {
  const [left, right] = values
    .slice(0, 2)
    .map((value) => BigInt(String(value).replace(".", "")));
  const power = (scale = 0) => 10n ** BigInt(scale);
  const scale = field.scale ?? 0;
  const factor = power(scale);
  const source = power(operands[0].field.scale);
  let amount: bigint;
  switch (op) {
    case "to_decimal":
      amount = divide(left * factor, source, false);
      break;
    case "divide_decimal":
      amount = divide(
        left * factor * power(operands[1].field.scale),
        right * source,
        true,
      );
      break;
    case "+":
      amount = left + right;
      break;
    case "-":
      amount = left - right;
      break;
    case "*":
      amount = divide(left * right, factor, false);
      break;
    default:
      return failure("Unsupported decimal operation.");
  }
  const sign = amount < 0n ? "-" : "";
  const digits = (amount < 0n ? -amount : amount)
    .toString()
    .padStart(scale + 1, "0");
  return (
    sign +
    (scale ? digits.slice(0, -scale) + "." + digits.slice(-scale) : digits)
  );
}

function apply(
  op: string,
  args: readonly IndexExpression[],
  values: readonly IndexScalar[],
  field: IndexField,
): IndexScalar {
  if (values.includes(null)) return null;
  const [a, b] = values;
  if (field.codec === "decimal-v1") return decimal(op, args, values, field);
  const compare = () => compareIndexValues(args[0].field, a, b);
  switch (op) {
    case "=":
      return compare() === 0;
    case "!=":
      return compare() !== 0;
    case "<":
      return compare() < 0;
    case ">":
      return compare() > 0;
    case "<=":
      return compare() <= 0;
    case ">=":
      return compare() >= 0;
    case "not":
      return !a;
    case "+":
      return Number(a) + Number(b);
    case "-":
      return Number(a) - Number(b);
    case "*":
      return Number(a) * Number(b);
    case "/":
      if (b === 0) return failure("Division by zero.");
      return Number(a) / Number(b);
    case "to_float":
      return a;
    case "concat":
      return values.join("");
    case "trim":
      return String(a).trim();
    case "lower":
      return indexLowercase(String(a));
    case "upper":
      return indexUppercase(String(a));
    case "year":
      return Number(String(a).slice(0, 4));
    case "calendar_day":
      return calendarDay(String(a), String(b));
    default:
      return failure(`Unknown operator ${op}.`);
  }
}

export function evaluateIndexExpression(
  expression: IndexExpression,
  read: (alias: string, path: IndexPath, reference: IndexReference) => unknown,
): IndexScalar {
  function evaluate(node: IndexExpression): IndexScalar {
    if (node.kind === "reference") {
      const value = read(node.alias, node.path, node);
      return normalizeIndexScalar(
        node.field,
        value === undefined ? null : value,
      );
    }
    if (node.kind === "literal") return node.value;
    const { args, op } = node;
    if (op === "calendar_day" && node.timeZoneDatabase !== calendarRelease)
      throw new ModelIndexError(
        "CAPABILITY",
        "Unsupported time-zone database version.",
      );
    switch (op) {
      case "case":
        for (let i = 0; i < args.length - 1; i += 2)
          if (evaluate(args[i]) === true) return evaluate(args[i + 1]);
        return evaluate(args[args.length - 1]);
      case "coalesce":
        for (const arg of args) {
          const value = evaluate(arg);
          if (value !== null) return value;
        }
        return null;
      case "is_missing": {
        const ref = args[0] as IndexReference;
        return read(ref.alias, ref.path, ref) === undefined;
      }
      case "is":
        return evaluate(args[0]) === null;
      case "is not":
        return evaluate(args[0]) !== null;
      case "and":
      case "or": {
        const decisive = op === "or";
        const left = evaluate(args[0]);
        if (left === decisive) return decisive;
        const right = evaluate(args[1]);
        if (right === decisive) return decisive;
        return left === null || right === null ? null : !decisive;
      }
      case "in":
      case "not in": {
        const [left, ...items] = args.map(evaluate);
        if (!items.length) return op === "not in";
        if (left === null) return null;
        if (
          items.some(
            (value) =>
              value !== null &&
              compareIndexValues(args[0].field, left, value) === 0,
          )
        )
          return op === "in";
        return items.includes(null) ? null : op === "not in";
      }
      default: {
        const result = apply(op, args, args.map(evaluate), node.field);
        try {
          return normalizeIndexScalar(node.field, result);
        } catch {
          const message = `The result of ${op} is outside the ${node.field.type} domain.`;
          if (["int-v1", "float-v1", "decimal-v1"].includes(node.field.codec))
            throw new IndexExpressionOverflow(message);
          return failure(message);
        }
      }
    }
  }
  return evaluate(expression);
}
