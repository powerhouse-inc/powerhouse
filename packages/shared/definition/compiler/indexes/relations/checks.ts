import { DefinitionError } from "../../../kernel/diagnostics.js";
import { ModelIndexError } from "../model/error.js";
import { IndexQueryError } from "../errors.js";
import { compilerDiagnostics } from "../../diagnostic-codes.js";
import {
  canonicalJson,
  isAuthoredSchemaName,
} from "../../../kernel/primitives.js";
import type { IndexField } from "../contract.js";

const repairs = {
  SOURCE:
    "Bind a materialized version by its declared alias and qualify its columns. Use $id for document identity.",
  NAME: "Use a unique, non-reserved GraphQL name.",
  GRAIN:
    "Declare the qualified identity of each contribution within a group and a compatible unit partition.",
  ORDER: "Match the selected key tuple, its codecs and its enum order.",
  ACCESS:
    "Bind the source scopes and audience without widening the upstream access policy.",
  EXPRESSION:
    "Use a supported synchronous select with explicit aliases. Move sorting and paging to the read request.",
  CAPABILITY: "Choose an available, versioned source or computation.",
  PATH: "Use a scalar field from this version or an explicit from() projection.",
  INPUT: "Provide the declared scalar or list and its bounds.",
  LIMIT:
    "Use positive bounded integer limits and keep plan size within the supported budget.",
  IDENTITY: "Bind a complete document and item identity.",
} as const;
export type Problem = keyof typeof repairs;
export function fail(
  kind: Problem,
  message: string,
  path: readonly (string | number)[] = ["query"],
): never {
  return compilerDiagnostics.fail({
    code: `PH-DM-INDEX-${kind}`,
    path,
    message,
    repair: repairs[kind],
  });
}

export function checkedDeclaration<T>(
  read: () => T,
  problem: Problem = "EXPRESSION",
): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof DefinitionError) throw error;
    if (error instanceof ModelIndexError)
      return compilerDiagnostics.fail({
        code: error.code,
        path: error.path,
        message: error.message,
        repair: error.repair,
      });
    return fail(
      problem,
      error instanceof Error
        ? error.message
        : "The declaration could not be resolved.",
    );
  }
}

export function checkName(
  name: unknown,
  path: readonly (string | number)[] = ["name"],
): asserts name is string {
  if (
    !isAuthoredSchemaName(name) ||
    Object.hasOwn(Object.prototype, name) ||
    name === "prototype" ||
    name === "then"
  ) {
    fail("NAME", `Invalid or reserved index name '${String(name)}'.`, path);
  }
}

export function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export function object(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

export function checkKeys(
  value: unknown,
  keys: readonly string[],
  path: readonly (string | number)[] = ["query"],
  kind: Problem = "EXPRESSION",
): asserts value is Record<string, unknown> {
  if (!object(value)) fail(kind, "Expected a plain record.", path);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      typeof key !== "string" ||
      !keys.includes(key) ||
      !descriptor?.enumerable ||
      !("value" in descriptor)
    ) {
      fail(kind, `Unsupported property '${String(key)}'.`, [
        ...path,
        String(key),
      ]);
    }
  }
}

export function checkTree(root: unknown): void {
  const stack: { item: unknown; depth: number }[] = [{ item: root, depth: 0 }];
  let count = 0;
  while (stack.length) {
    const { item, depth } = stack.pop()!;
    if (depth > 128 || ++count > 100_000)
      fail(
        "LIMIT",
        "A cyclic or overly large index expression cannot be compiled.",
      );
    if (item === null || typeof item !== "object") continue;
    if (!Array.isArray(item) && !object(item))
      fail("EXPRESSION", "Expected plain expression data.");
    if (
      isList(item) &&
      (item.length > 100_000 || item.length !== Object.keys(item).length)
    )
      fail("LIMIT", "An expression list must be dense and bounded.");
    for (const key of Reflect.ownKeys(item)) {
      if (Array.isArray(item) && key === "length") continue;
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (
        typeof key !== "string" ||
        !descriptor?.enumerable ||
        !("value" in descriptor)
      )
        fail("EXPRESSION", "An expression contains a non-data property.");
      stack.push({ item: descriptor.value, depth: depth + 1 });
    }
  }
}

export function same(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

export function parameterField(
  parameters: Readonly<Record<string, IndexField>>,
  name: string,
  predicate: boolean,
): IndexField {
  if (!Object.hasOwn(parameters, name))
    fail("INPUT", "Declare this query parameter.", ["parameters", name]);
  if (!predicate)
    fail("INPUT", "Use parameters only in on, where or having predicates.", [
      "parameters",
      name,
    ]);
  return fieldOf(parameters[name]);
}

export function fieldOf(field: IndexField): IndexField {
  const { codec, type, nullable, enumOrder, enumValues, precision, scale } =
    field;
  return {
    codec,
    type,
    nullable,
    ...(enumOrder && { enumOrder }),
    ...(enumValues && { enumValues }),
    ...(precision !== undefined && { precision }),
    ...(scale !== undefined && { scale }),
  };
}

export function compatible(left: IndexField, right: IndexField): boolean {
  return (
    (left.codec === "text-v1" &&
      right.codec === "text-v1" &&
      left.nullable === right.nullable) ||
    same(fieldOf(left), fieldOf(right))
  );
}

type RuntimeCode =
  | "INDEX_INCOMPLETE"
  | "INDEX_INVALID_QUERY"
  | "INDEX_LIMIT"
  | "INDEX_OVERFLOW"
  | "INDEX_EVALUATION_FAILED"
  | "INDEX_UNAVAILABLE"
  | "INDEX_CAPABILITY_MISSING";

export function reject(code: RuntimeCode): never {
  throw new IndexQueryError(code);
}

export function readLimit(
  value: unknown,
  path: readonly (string | number)[],
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    fail("LIMIT", "Expected a positive safe integer.", path);
  return value;
}
