import { canonicalJson } from "../../../kernel/primitives.js";
import type { IndexPath } from "../contract.js";
import type { ModelIndexOptions, ModelIndexSelector } from "../model/plan.js";
import { ModelIndexError } from "../model/error.js";
import {
  failSelector,
  selectorLimits,
  SelectorBudget,
  transfer,
  type IndexSelectorLimits,
} from "./data.js";
import { binary, call, finite, read } from "./operations.js";
import {
  validateIndexSelectorProgram,
  type IndexSelectorExpression,
  type IndexSelectorProgram,
} from "./program.js";

export type IndexSelectorExecutor = NonNullable<
  ModelIndexOptions["selectorExecutor"]
>;

function checkProjection(selector: ModelIndexSelector, input: unknown) {
  function invalid(): never {
    throw new ModelIndexError(
      "INPUT",
      "Selector input does not match the declared projection.",
    );
  }
  function keys(value: unknown, allowed: readonly string[], exact = true) {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
    const fields = Object.keys(value);
    const names = new Set(allowed);
    if (
      (exact && names.size !== fields.length) ||
      fields.some((key) => !names.has(key))
    )
      invalid();
  }
  function metadata(value: unknown, path: IndexPath) {
    if (path.length === 1 && path[0] === "header") {
      keys(
        value,
        ["id", "branch", "name", "slug", "documentType", "createdAtUtcIso"],
        false,
      );
    }
    if (path.length === 2 && path[0] === "state" && path[1] === "document")
      keys(value, ["version"]);
  }
  const { inputs, reads } = selector;
  if (inputs && !reads && Object.keys(inputs).length) {
    keys(input, Object.keys(inputs));
    for (const [name, path] of Object.entries(inputs))
      metadata(read(input, name), path);
    return;
  }
  if (inputs || !reads?.length || new Set(reads).size !== reads.length)
    invalid();
  const roots: string[] = [];
  const scopes: string[] = [];
  for (const root of reads) {
    if (root === "header") roots.push(root);
    else if (
      root === "state.global" ||
      root === "state.local" ||
      root === "state.document"
    )
      scopes.push(root.slice(6));
    else invalid();
  }
  if (scopes.length) roots.push("state");
  keys(input, roots);
  if (roots.includes("header")) metadata(read(input, "header"), ["header"]);
  if (scopes.length) {
    const state = read(input, "state");
    keys(state, scopes);
    if (scopes.includes("document"))
      metadata(read(state, "document"), ["state", "document"]);
  }
}

function evaluate(
  body: IndexSelectorExpression,
  input: unknown,
  budget: SelectorBudget,
) {
  const slots: unknown[] = [input];
  async function values(items: readonly IndexSelectorExpression[]) {
    budget.charge(1, 32 + items.length * 8);
    const result: unknown[] = [];
    for (const item of items) result.push(await run(item));
    return result;
  }
  async function run(expr: IndexSelectorExpression): Promise<unknown> {
    budget.charge();
    const pause = budget.checkpoint();
    if (pause) await pause;
    switch (expr[0]) {
      case "literal":
        return expr[1];
      case "missing":
        return undefined;
      case "slot":
        return slots[expr[1]];
      case "get":
      case "optional": {
        const receiver = await run(expr[1]);
        if (expr[0] === "optional" && receiver == null) return undefined;
        return read(receiver, await run(expr[2]));
      }
      case "array":
        return values(expr[1]);
      case "object": {
        budget.charge(1, 32 + expr[1].length * 24);
        const result = Object.create(null) as Record<string, unknown>;
        for (const [name, value] of expr[1]) result[name] = await run(value);
        return result;
      }
      case "bind": {
        const base = slots.length;
        budget.charge(1, expr[1].length * 8);
        for (const binding of expr[1]) slots.push(await run(binding));
        const result = await run(expr[2]);
        slots.length = base;
        return result;
      }
      case "if":
        return run((await run(expr[1])) ? expr[2] : expr[3]);
      case "unary": {
        const value = await run(expr[2]);
        switch (expr[1]) {
          case "!":
            return !value;
          case "-":
            return finite(-finite(value));
          case "+":
            return finite(value);
          case "typeof":
            return typeof value;
          case "nullish":
            return value == null;
        }
        break;
      }
      case "binary": {
        const left = await run(expr[2]);
        if (
          (expr[1] === "&&" && !left) ||
          (expr[1] === "||" && left) ||
          (expr[1] === "??" && left != null)
        )
          return left;
        return binary(expr[1], left, await run(expr[3]), budget);
      }
      case "call":
        return call(expr[1], await values(expr[2]), budget);
      case "iterate":
      case "reduce": {
        const array = await run(expr[0] === "reduce" ? expr[1] : expr[2]);
        if (!Array.isArray(array)) failSelector();
        const base = slots.length;
        const method = expr[0] === "reduce" ? "reduce" : expr[1];
        let accumulator = expr[0] === "reduce" ? await run(expr[2]) : undefined;
        const result: unknown[] = [];
        budget.charge(1, 64);
        for (let i = 0; i < array.length; i++) {
          budget.charge();
          const item: unknown = array[i];
          if (method === "reduce") slots.push(accumulator);
          slots.push(item, i, array);
          const value = await run(expr[3]);
          slots.length = base;
          if (method === "reduce") accumulator = value;
          else if (method === "find") {
            if (value) return item;
          } else if (method === "some") {
            if (value) return true;
          } else if (method === "every") {
            if (!value) return false;
          } else if (method === "flatMap" && Array.isArray(value)) {
            budget.charge(value.length, 8 * value.length);
            for (const member of value) result.push(member);
          } else if (method !== "filter" || value) {
            budget.charge(1, 8);
            result.push(method === "filter" ? item : value);
          }
        }
        if (method === "reduce") return accumulator;
        if (method === "find") return undefined;
        if (method === "some" || method === "every") return method === "every";
        return result;
      }
    }
    return failSelector();
  }
  return run(body);
}

export function createIndexSelectorExecutor(
  programs: readonly IndexSelectorProgram[],
  options?: IndexSelectorLimits,
): IndexSelectorExecutor {
  const limits = selectorLimits(options);
  const installed = new Map<string, Map<number, IndexSelectorProgram>>();
  for (const candidate of programs) {
    const program = validateIndexSelectorProgram(
      candidate,
      undefined,
      limits.programBytes,
    );
    const key = canonicalJson(program.id);
    const revisions =
      installed.get(key) ?? new Map<number, IndexSelectorProgram>();
    const previous = revisions.get(program.revision);
    if (previous && previous.artifactDigest !== program.artifactDigest) {
      throw new ModelIndexError(
        "REVISION",
        "Conflicting artifacts for one selector revision.",
        [...program.id, program.revision],
      );
    }
    revisions.set(program.revision, program);
    installed.set(key, revisions);
  }
  return async ({ selector, handle, input, signal }) => {
    const budget = new SelectorBudget(limits, signal);
    const { id, revision } = selector;
    const binding = Object.getOwnPropertyDescriptor(handle, "selector");
    if (
      handle.source !== "model" ||
      id[0] !== handle.documentType ||
      id[1] !== handle.version ||
      id[2] !== handle.name ||
      (binding &&
        (!binding.value ||
          (binding.value !== selector &&
            canonicalJson(binding.value) !== canonicalJson(selector))))
    ) {
      throw new ModelIndexError(
        "REVISION",
        "Selector does not belong to this model plan.",
      );
    }
    const revisions = installed.get(canonicalJson(id));
    if (
      !revisions ||
      !Object.is(selector.decoder, 1) ||
      !Object.is(selector.runtime, 1)
    ) {
      throw new ModelIndexError(
        "CAPABILITY",
        "No compatible selector artifact is installed for this revision.",
      );
    }
    const program = revisions.get(revision);
    if (!program || program.programDigest !== selector.programDigest) {
      throw new ModelIndexError(
        "REVISION",
        "Installed selector content differs from the model plan.",
      );
    }
    const decoded = transfer(input, "input", limits.inputBytes, budget);
    checkProjection(selector, decoded);
    const result = await evaluate(program.body, decoded, budget);
    signal?.throwIfAborted();
    return transfer(result, "output", limits.outputBytes, budget);
  };
}
