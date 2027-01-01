import { ModelIndexError } from "../model/error.js";

export type IndexSelectorLimits = {
  readonly instructions?: number;
  /** Logical heap bytes for input, intermediate values, and result transfer. */
  readonly bytes?: number;
  /** Encoded UTF-8 JSON bytes at each transfer boundary. */
  readonly programBytes?: number;
  readonly inputBytes?: number;
  readonly outputBytes?: number;
};

const defaults = {
  instructions: 100_000,
  bytes: 16 * 1024 * 1024,
  programBytes: 256 * 1024,
  inputBytes: 1024 * 1024,
  outputBytes: 1024 * 1024,
};
const encoder = new TextEncoder();

export function selectorLimits(options: IndexSelectorLimits = {}) {
  const limits = { ...defaults };
  for (const key of Object.keys(limits) as (keyof IndexSelectorLimits)[]) {
    const limit = options[key];
    if (limit === undefined) continue;
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > defaults[key]) {
      throw new ModelIndexError(
        "LIMIT",
        "Invalid selector budget for " + key + ".",
      );
    }
    limits[key] = limit;
  }
  return limits;
}

export function exhausted(): never {
  throw new ModelIndexError(
    "LIMIT",
    "The selector exhausted its execution or transfer budget.",
  );
}

export function failSelector(): never {
  throw new ModelIndexError(
    "SELECTOR",
    "The selector could not produce a portable result.",
  );
}

export class SelectorBudget {
  private instructions: number;
  private bytes: number;
  private slice = 0;
  constructor(
    limits: Required<IndexSelectorLimits>,
    private readonly signal?: AbortSignal,
  ) {
    this.instructions = limits.instructions;
    this.bytes = limits.bytes;
    this.signal?.throwIfAborted();
  }

  charge(instructions = 1, bytes = 0) {
    this.instructions -= instructions;
    this.bytes -= bytes;
    this.slice += instructions;
    if (this.instructions < 0 || this.bytes < 0) exhausted();
  }

  text(length: number) {
    this.charge(1 + Math.ceil(length / 64), length * 2);
  }

  checkpoint(): Promise<void> | undefined {
    this.signal?.throwIfAborted();
    if (this.slice < 1024) return;
    this.slice = 0;
    return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
      this.signal?.throwIfAborted();
    });
  }
}

function compareUtf8(a: string, b: string): number {
  // Well-formed strings sort by Unicode scalar value in UTF-8, unlike UTF-16.
  for (let i = 0; i < a.length && i < b.length;) {
    const left = a.codePointAt(i)!;
    const right = b.codePointAt(i)!;
    if (left !== right) return left - right;
    i += left > 0xffff ? 2 : 1;
  }
  return a.length - b.length;
}

type Boundary = "program" | "input" | "output";

export function transfer(
  source: unknown,
  boundary: Boundary,
  maxBytes: number,
  budget: SelectorBudget,
): unknown {
  const ancestors = new Set<object>();
  let remaining = maxBytes;
  function reject(): never {
    if (boundary === "input")
      throw new ModelIndexError(
        "INPUT",
        "Expected plain, acyclic selector input.",
      );
    if (boundary === "program")
      throw new ModelIndexError(
        "CAPABILITY",
        "Expected a data-only selector program.",
      );
    return failSelector();
  }
  function consume(size: number) {
    remaining -= size;
    if (remaining < 0) exhausted();
  }
  function text(value: string): string {
    if (value.length > remaining) exhausted();
    budget.text(value.length);
    const decoded = value.toWellFormed();
    if (boundary === "program" && decoded !== value) reject();
    consume(encoder.encode(JSON.stringify(decoded)).length);
    return decoded;
  }
  function copy(value: unknown, depth: number): unknown {
    budget.charge(1, 8);
    if (depth > 128) exhausted();
    if (typeof value === "string") return text(value);
    if (value === null || typeof value === "boolean") {
      consume(value === false ? 5 : 4);
      return value;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      consume(JSON.stringify(value).length);
      return value === 0 ? 0 : value;
    }
    if (typeof value !== "object" || ancestors.has(value)) reject();
    const array = Array.isArray(value);
    const prototype: unknown = Object.getPrototypeOf(value);
    if (
      array
        ? prototype !== Array.prototype
        : prototype !== null && prototype !== Object.prototype
    )
      reject();
    ancestors.add(value);
    function reserve(count: number) {
      consume(2 + Math.max(count - 1, 0) + (array ? 0 : count));
      budget.charge(count, 32 + 16 * count);
    }
    function own(key: string | number) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !("value" in descriptor)) reject();
      return copy(descriptor.value, depth + 1);
    }
    if (array) {
      const count: unknown = Object.getOwnPropertyDescriptor(
        value,
        "length",
      )?.value;
      if (
        typeof count !== "number" ||
        !Number.isSafeInteger(count) ||
        count < 0
      )
        reject();
      reserve(count);
      if (Reflect.ownKeys(value).length !== count + 1) reject();
      const result: unknown[] = [];
      for (let i = 0; i < count; i++) result.push(own(i));
      ancestors.delete(value);
      return Object.freeze(result);
    }
    const keys = Reflect.ownKeys(value);
    reserve(keys.length);
    const entries: [string, unknown][] = [];
    for (const key of keys) {
      if (typeof key !== "string") reject();
      entries.push([text(key), own(key)]);
    }
    entries.sort(([a], [b]) => compareUtf8(a, b));
    const result = Object.create(null) as Record<string, unknown>;
    for (const [key, member] of entries) {
      if (Object.hasOwn(result, key)) reject();
      result[key] = member;
    }
    ancestors.delete(value);
    return Object.freeze(result);
  }
  try {
    return copy(source, 0);
  } catch (error) {
    if (error instanceof ModelIndexError) throw error;
    return reject();
  }
}
