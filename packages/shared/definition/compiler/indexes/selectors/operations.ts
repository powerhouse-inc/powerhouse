import { failSelector, type SelectorBudget } from "./data.js";
import type { IndexSelectorBinary, IndexSelectorIntrinsic } from "./program.js";

export function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) failSelector();
  return value === 0 ? 0 : value;
}

function text(value: unknown): string {
  if (typeof value !== "string") failSelector();
  return value;
}

function primitive(value: unknown): string {
  if (value !== null && typeof value === "object") failSelector();
  return String(value);
}

function property(
  receiver: unknown,
  key: unknown,
): PropertyDescriptor | undefined {
  if (receiver == null || (typeof key !== "string" && typeof key !== "number"))
    failSelector();
  return Object.getOwnPropertyDescriptor(receiver, key);
}

export function read(receiver: unknown, key: unknown): unknown {
  return property(receiver, key)?.value;
}

export function binary(
  op: IndexSelectorBinary,
  left: unknown,
  right: unknown,
  budget: SelectorBudget,
): unknown {
  switch (op) {
    case "&&":
    case "||":
    case "??":
      return right;
    case "===":
    case "!==":
      if (typeof left === "string" && typeof right === "string")
        budget.charge(Math.ceil(Math.min(left.length, right.length) / 64));
      return op === "===" ? left === right : left !== right;
    case "+": {
      if (typeof left !== "string" && typeof right !== "string")
        return finite(finite(left) + finite(right));
      const a = primitive(left);
      const b = primitive(right);
      budget.text(a.length + b.length);
      return a + b;
    }
    case "-":
      return finite(finite(left) - finite(right));
    case "*":
      return finite(finite(left) * finite(right));
    case "/":
      return finite(finite(left) / finite(right));
    case "%":
      return finite(finite(left) % finite(right));
    case "<":
    case ">":
    case "<=":
    case ">=": {
      let compare: number;
      if (typeof left === "string" && typeof right === "string") {
        budget.charge(Math.ceil(Math.min(left.length, right.length) / 64));
        compare = left < right ? -1 : left > right ? 1 : 0;
      } else {
        compare = finite(left) - finite(right);
      }
      if (op === "<") return compare < 0;
      if (op === ">") return compare > 0;
      return op === "<=" ? compare <= 0 : compare >= 0;
    }
  }
}

export function call(
  name: IndexSelectorIntrinsic,
  args: readonly unknown[],
  budget: SelectorBudget,
): unknown {
  const [value, arg, last] = args;
  const index = (n: unknown, fallback: number) =>
    n === undefined ? fallback : finite(n);
  switch (name) {
    case "Object.keys":
    case "Object.values":
    case "Object.entries": {
      if (!value || typeof value !== "object") failSelector();
      const entrySize = name === "Object.entries" ? 56 : 8;
      if (Array.isArray(value))
        budget.charge(value.length, value.length * entrySize);
      const keys = Object.keys(value);
      if (!Array.isArray(value))
        budget.charge(keys.length, keys.length * entrySize);
      if (name === "Object.keys") return keys;
      return keys.map((key) =>
        name === "Object.values" ? read(value, key) : [key, read(value, key)],
      );
    }
    case "Object.hasOwn":
      return !!property(value, arg);
    case "Array.isArray":
      return Array.isArray(value);
    case "Number.isFinite":
      return Number.isFinite(value);
    case "Number.isInteger":
      return Number.isInteger(value);
    case "Math.abs":
      return Math.abs(finite(value));
    case "Math.floor":
      return finite(Math.floor(finite(value)));
    case "Math.ceil":
      return finite(Math.ceil(finite(value)));
    case "Math.trunc":
      return finite(Math.trunc(finite(value)));
    case "Math.round":
      return finite(Math.round(finite(value)));
    case "Math.min":
      return finite(Math.min(...args.map(finite)));
    case "Math.max":
      return finite(Math.max(...args.map(finite)));
    case "String": {
      const result = primitive(value);
      budget.text(result.length);
      return result;
    }
    case "startsWith":
    case "endsWith": {
      const source = text(value);
      const needle = text(arg);
      budget.charge(Math.ceil(needle.length / 64));
      return name === "startsWith"
        ? source.startsWith(needle, index(last, 0))
        : source.endsWith(needle, index(last, source.length));
    }
    case "includes": {
      if (Array.isArray(value)) {
        const offset = Math.trunc(index(last, 0));
        const start = offset < 0 ? Math.max(0, value.length + offset) : offset;
        for (let i = start; i < value.length; i++) {
          budget.charge();
          if (binary("===", value[i], arg, budget)) return true;
        }
        return false;
      }
      const source = text(value);
      const needle = text(arg);
      budget.charge(
        Math.ceil((source.length * Math.max(1, needle.length)) / 64),
      );
      return source.includes(needle, index(last, 0));
    }
    case "slice":
    case "at": {
      if (!Array.isArray(value) && typeof value !== "string") failSelector();
      if (name === "at") return value.at(finite(arg));
      if (typeof value === "string") budget.text(value.length);
      else budget.charge(value.length, 8 * value.length);
      return value.slice(index(arg, 0), index(last, value.length));
    }
    case "join": {
      if (!Array.isArray(value)) failSelector();
      const separator = arg === undefined ? "," : text(arg);
      budget.charge(value.length);
      let length = Math.max(0, value.length - 1) * separator.length;
      for (const member of value)
        if (member != null) length += primitive(member).length;
      budget.text(length);
      return value.join(separator);
    }
  }
}
