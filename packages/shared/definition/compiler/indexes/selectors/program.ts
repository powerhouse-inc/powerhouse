import { canonicalDigest, canonicalJson } from "../../../kernel/primitives.js";
import type { IndexScalar } from "../contract.js";
import { ModelIndexError } from "../model/error.js";
import { exhausted, selectorLimits, SelectorBudget, transfer } from "./data.js";

const unary = ["!", "-", "+", "typeof", "nullish"] as const;
const binary = [
  "+",
  "-",
  "*",
  "/",
  "%",
  "===",
  "!==",
  "<",
  "<=",
  ">",
  ">=",
  "&&",
  "||",
  "??",
] as const;
const iterations = [
  "map",
  "filter",
  "flatMap",
  "some",
  "every",
  "find",
] as const;
const arities = {
  "Object.keys": [1, 1],
  "Object.values": [1, 1],
  "Object.entries": [1, 1],
  "Object.hasOwn": [2, 2],
  "Array.isArray": [1, 1],
  "Number.isFinite": [1, 1],
  "Number.isInteger": [1, 1],
  "Math.abs": [1, 1],
  "Math.floor": [1, 1],
  "Math.ceil": [1, 1],
  "Math.round": [1, 1],
  "Math.trunc": [1, 1],
  "Math.min": [1, 64],
  "Math.max": [1, 64],
  String: [1, 1],
  startsWith: [2, 3],
  endsWith: [2, 3],
  includes: [2, 3],
  slice: [1, 3],
  at: [2, 2],
  join: [1, 2],
} as const;

export type IndexSelectorUnary = (typeof unary)[number];
export type IndexSelectorBinary = (typeof binary)[number];
export type IndexSelectorIntrinsic = keyof typeof arities;
export type IndexSelectorIteration = (typeof iterations)[number];

export const indexSelectorLanguage = Object.freeze({
  binary(name: unknown): name is IndexSelectorBinary {
    return binary.some((value) => value === name);
  },
  iteration(name: unknown): name is IndexSelectorIteration {
    return iterations.some((value) => value === name);
  },
  intrinsic(name: unknown): name is IndexSelectorIntrinsic {
    return typeof name === "string" && Object.hasOwn(arities, name);
  },
});

/** Slot zero holds the input. Bindings are sequential. Iterators append item, index and array. */
export type IndexSelectorExpression =
  | readonly ["literal", IndexScalar]
  | readonly ["missing"]
  | readonly ["slot", number]
  | readonly ["get" | "optional", Expr, Expr]
  | readonly ["array", readonly Expr[]]
  | readonly ["object", readonly (readonly [string, Expr])[]]
  | readonly ["bind", readonly Expr[], Expr]
  | readonly ["if", Expr, Expr, Expr]
  | readonly ["unary", IndexSelectorUnary, Expr]
  | readonly ["binary", IndexSelectorBinary, Expr, Expr]
  | readonly ["call", IndexSelectorIntrinsic, readonly Expr[]]
  | readonly ["iterate", IndexSelectorIteration, Expr, Expr]
  | readonly ["reduce", Expr, Expr, Expr];

type Expr = IndexSelectorExpression;

export type IndexSelectorId = readonly [string, number, string, "select"];

export interface IndexSelectorRevision {
  readonly id: IndexSelectorId;
  readonly revision: number;
  readonly programDigest: string;
  readonly targetDigest: string;
  readonly toolchainDigest: string;
  readonly artifactDigest: string;
}

export interface IndexSelectorProgram extends IndexSelectorRevision {
  readonly formatVersion: 1;
  readonly decoder: 1;
  readonly runtime: 1;
  readonly target: "portable";
  readonly toolchain: string;
  readonly body: IndexSelectorExpression;
}

function invalid(message = "Invalid portable selector program."): never {
  throw new ModelIndexError("CAPABILITY", message);
}

function validateBody(body: unknown): asserts body is Expr {
  let remaining = 4096;
  function check(expr: unknown, slots: number) {
    if (--remaining < 0) exhausted();
    if (!Array.isArray(expr)) invalid();
    const items: readonly unknown[] = expr;
    const [op, a, b, c] = items;
    function size(length: number) {
      if (items.length !== length) invalid();
    }
    switch (op) {
      case "literal":
        size(2);
        if (
          a !== null &&
          typeof a !== "string" &&
          typeof a !== "boolean" &&
          typeof a !== "number"
        )
          invalid();
        break;
      case "missing":
        size(1);
        break;
      case "slot":
        size(2);
        if (
          typeof a !== "number" ||
          !Number.isSafeInteger(a) ||
          a < 0 ||
          a >= slots
        )
          invalid();
        break;
      case "get":
      case "optional":
        size(3);
        check(a, slots);
        check(b, slots);
        break;
      case "array":
        size(2);
        if (!Array.isArray(a)) invalid();
        for (const item of a) check(item, slots);
        break;
      case "object": {
        size(2);
        if (!Array.isArray(a)) invalid();
        const names = new Set<string>();
        for (const entry of a) {
          if (
            !Array.isArray(entry) ||
            entry.length !== 2 ||
            typeof entry[0] !== "string" ||
            names.has(entry[0])
          )
            invalid();
          names.add(entry[0]);
          check(entry[1], slots);
        }
        break;
      }
      case "bind":
        size(3);
        if (!Array.isArray(a)) invalid();
        for (const item of a) check(item, slots++);
        check(b, slots);
        break;
      case "if":
      case "reduce":
        size(4);
        check(a, slots);
        check(b, slots);
        check(c, op === "reduce" ? slots + 4 : slots);
        break;
      case "unary":
        size(3);
        if (!unary.some((value) => value === a)) invalid();
        check(b, slots);
        break;
      case "binary":
      case "iterate":
        size(4);
        if (
          !(op === "iterate"
            ? indexSelectorLanguage.iteration(a)
            : indexSelectorLanguage.binary(a))
        )
          invalid();
        check(b, slots);
        check(c, op === "iterate" ? slots + 3 : slots);
        break;
      case "call": {
        size(3);
        if (!indexSelectorLanguage.intrinsic(a) || !Array.isArray(b)) invalid();
        const [min, max] = arities[a];
        if (b.length < min || b.length > max) invalid();
        for (const arg of b) check(arg, slots);
        break;
      }
      default:
        invalid();
    }
  }
  check(body, 1);
}

type Source = Pick<
  IndexSelectorProgram,
  "id" | "revision" | "body" | "toolchain"
>;

function assemble(source: unknown): IndexSelectorProgram {
  if (!source || typeof source !== "object" || Array.isArray(source)) invalid();
  const { id, revision, toolchain, body } = source as Record<string, unknown>;
  if (
    !Array.isArray(id) ||
    id.length !== 4 ||
    typeof id[0] !== "string" ||
    !id[0] ||
    !Number.isSafeInteger(id[1]) ||
    id[1] < 1 ||
    typeof id[2] !== "string" ||
    !id[2] ||
    id[3] !== "select"
  )
    invalid();
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  ) {
    throw new ModelIndexError(
      "REVISION",
      "A positive selector revision is required.",
    );
  }
  if (typeof toolchain !== "string" || !toolchain) invalid();
  validateBody(body);
  const semantics = { formatVersion: 1, decoder: 1, runtime: 1 } as const;
  const target = "portable";
  const artifact = {
    ...semantics,
    id: Object.freeze([id[0], id[1], id[2], "select"] as const),
    revision,
    target,
    toolchain,
    body,
    programDigest: canonicalDigest({ ...semantics, body }),
    targetDigest: canonicalDigest({ ...semantics, target }),
    toolchainDigest: canonicalDigest({ toolchain }),
  } as const;
  return Object.freeze({
    ...artifact,
    artifactDigest: canonicalDigest(artifact),
  });
}

export function sealIndexSelectorProgram(source: Source): IndexSelectorProgram {
  const limits = selectorLimits();
  const program = assemble(
    transfer(
      source,
      "program",
      limits.programBytes,
      new SelectorBudget(limits),
    ),
  );
  if (
    new TextEncoder().encode(JSON.stringify(program)).length >
    limits.programBytes
  )
    exhausted();
  return program;
}

/** Rebuild and freeze the installed artifact. An expected digest must come from trusted install evidence. */
export function validateIndexSelectorProgram(
  value: unknown,
  expectedArtifactDigest?: string,
  programBytes?: number,
): IndexSelectorProgram {
  const limits = selectorLimits({ programBytes });
  const copy = transfer(
    value,
    "program",
    limits.programBytes,
    new SelectorBudget(limits),
  );
  const program = assemble(copy);
  if (
    canonicalJson(copy) !== canonicalJson(program) ||
    (expectedArtifactDigest !== undefined &&
      expectedArtifactDigest !== program.artifactDigest)
  ) {
    invalid("Selector content or target does not match the approved artifact.");
  }
  return program;
}

export function checkIndexSelectorRevision(
  program: IndexSelectorProgram,
  history: readonly IndexSelectorRevision[],
): void {
  const previous = history.filter(
    ({ id }) =>
      id[0] === program.id[0] &&
      id[1] === program.id[1] &&
      id[2] === program.id[2],
  );
  const same = previous.filter(({ revision }) => revision === program.revision);
  if (same.some((old) => old.programDigest !== program.programDigest)) {
    throw new ModelIndexError(
      "REVISION",
      "The selector program changed without a new revision.",
      [...program.id, program.revision],
    );
  }
  if (
    same.some(
      (old) =>
        old.targetDigest === program.targetDigest &&
        old.toolchainDigest === program.toolchainDigest &&
        old.artifactDigest !== program.artifactDigest,
    )
  ) {
    throw new ModelIndexError(
      "REVISION",
      "The selector artifact changed for the same target and toolchain.",
      [...program.id, program.revision],
    );
  }
  if (
    previous.some((old) => old.revision > program.revision) &&
    !same.some((old) => old.artifactDigest === program.artifactDigest)
  ) {
    throw new ModelIndexError(
      "REVISION",
      "Rollback requires a previously approved selector artifact.",
      [...program.id, program.revision],
    );
  }
}
