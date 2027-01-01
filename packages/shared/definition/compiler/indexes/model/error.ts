import type { DefinitionPath } from "../../../../document-model/index.js";
import {
  snapshotArray,
  snapshotRecord,
} from "../../../kernel/data-properties.js";
import { isAuthoredSchemaName, isNFC } from "../../../kernel/primitives.js";

const repairs = {
  PATH: "Choose a field from the selected version and bind each list with index.each.",
  REFERENCE:
    "Use a reference from the current binding and eb.case() for data-dependent choices.",
  EXPRESSION:
    "Use a registered expression with compatible scalar operands or an isolated selector.",
  SOURCE:
    "Bind the handle to its exact document type, model version and matching schema.",
  ACCESS:
    "Use narrower approved inputs and declare the required audience and drive policy.",
  ORDER:
    "Declare one direction and null policy per key and list every enum symbol exactly once.",
  NAME: "Give each declaration a unique, non-reserved GraphQL name.",
  EXPORT:
    "Regenerate the package entry and export each checked index and selector under its declared name.",
  IDENTITY:
    "Use one unique, required string ID per item and include the parent IDs for nested items.",
  INPUT:
    "Supply all required properties with values accepted by their declared codecs.",
  SELECTOR:
    "Return the declared key, identity and payload shape without extra fields.",
  REVISION:
    "Set a positive selector revision and bind the approved program for this version.",
  CAPABILITY: "Install a compatible verified evaluator before using this plan.",
  LIMIT:
    "Reduce the input size or select a host with sufficient processing limits.",
  COMPATIBILITY:
    "Regenerate the plan from the checked declaration for this model version.",
} as const;

export type ModelIndexCode = `PH-DM-INDEX-${keyof typeof repairs}`;

export class ModelIndexError extends Error {
  readonly code: ModelIndexCode;
  readonly repair: string;
  constructor(
    readonly issue: keyof typeof repairs,
    message: string,
    readonly path: DefinitionPath = [],
    readonly relatedPaths: readonly DefinitionPath[] = [],
    readonly details: {
      readonly expected?: string;
      readonly received?: string;
      readonly repair?: string;
    } = {},
  ) {
    super(message);
    this.name = "ModelIndexError";
    this.code = `PH-DM-INDEX-${issue}`;
    this.repair = details.repair ?? repairs[issue];
  }
  at(path: DefinitionPath): ModelIndexError {
    return new ModelIndexError(
      this.issue,
      this.message,
      path,
      this.relatedPaths,
      this.details,
    );
  }
}

export function record(
  value: unknown,
  path: DefinitionPath,
  keys?: readonly string[],
  code: keyof typeof repairs = "INPUT",
): Readonly<Record<string, unknown>> {
  const snapshot = snapshotRecord(value, keys, path);
  if (!snapshot.ok) {
    if (snapshot.reason === "unknown-key" && keys?.length)
      throw new ModelIndexError(
        code,
        `Unknown option ${snapshot.key}.`,
        snapshot.path,
        [],
        {
          expected: keys.join(", "),
          received: snapshot.key,
          repair: `Remove the option or choose one of ${keys.join(", ")}.`,
        },
      );
    throw new ModelIndexError(
      code,
      `Expected a plain record of data properties (${snapshot.reason}).`,
      snapshot.path,
    );
  }
  return snapshot.value;
}

export function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export function array(
  value: unknown,
  path: DefinitionPath,
  code: keyof typeof repairs = "INPUT",
): readonly unknown[] {
  const snapshot = snapshotArray(value, path);
  if (!snapshot.ok) {
    throw new ModelIndexError(
      code,
      `Expected a dense array of data properties (${snapshot.reason}).`,
      snapshot.path,
    );
  }
  return snapshot.value;
}

export function checkName(
  name: unknown,
  path: DefinitionPath,
): asserts name is string {
  if (
    !isAuthoredSchemaName(name) ||
    !isNFC(name) ||
    Object.hasOwn(Object.prototype, name) ||
    name === "prototype" ||
    name === "then" ||
    name === "default"
  ) {
    throw new ModelIndexError(
      "NAME",
      `Invalid or reserved index name ${String(name)}.`,
      path,
    );
  }
}
