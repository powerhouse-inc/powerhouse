import type { DefinitionPath } from "../../../../document-model/index.js";
import type { IndexField } from "../contract.js";
import { normalizeIndexScalar } from "../values.js";
import { ModelIndexError } from "./error.js";
import type { ModelBinding } from "./plan.js";

export interface Located {
  readonly value: unknown;
  readonly path: DefinitionPath;
}

export function member(
  value: unknown,
  key: string,
  path: DefinitionPath,
): unknown {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (Object.getPrototypeOf(value) !== null &&
      Object.getPrototypeOf(value) !== Object.prototype)
  ) {
    throw new ModelIndexError(
      "INPUT",
      "Expected a plain object.",
      path.slice(0, -1),
    );
  }
  const field = Object.getOwnPropertyDescriptor(value, key);
  if (field === undefined) return undefined;
  if (!("value" in field) || !field.enumerable || field.value === undefined)
    throw new ModelIndexError(
      "INPUT",
      "Expected an enumerable data value.",
      path,
    );
  return field.value;
}

export function readPath(
  document: unknown,
  binding: ModelBinding,
  items: readonly (Located & { readonly prefix: number })[] = [],
): Located {
  const { path, alias, optional } = binding;
  const item = alias === "doc" ? undefined : items[Number(alias.slice(4))];
  const start = item?.prefix ?? 0;
  const actual: (string | number)[] = [...(item?.path ?? [])];
  let value = item ? item.value : document;
  for (let i = start; i < path.length; i++) {
    actual.push(path[i]);
    value = member(value, path[i], actual);
    if (value === undefined || value === null) {
      if (!optional.includes(i))
        throw new ModelIndexError(
          "INPUT",
          "A required field is absent or null.",
          actual,
        );
      break;
    }
  }
  return { path: actual, value };
}

export function decodeScalar(field: IndexField, input: Located) {
  try {
    return normalizeIndexScalar(field, input.value);
  } catch {
    throw new ModelIndexError(
      "INPUT",
      `Expected a valid ${field.type} value.`,
      input.path,
    );
  }
}
