import {
  verifyIndexDigest,
  validateModelIndex,
  ModelIndexError,
  type ModelModuleSource,
  type IndexHandle,
  type IndexId,
} from "@powerhousedao/shared/definition/internal";
import {
  canonicalJson,
  compareCodeUnits,
  snapshotRecord,
} from "@powerhousedao/shared/definition/kernel";
import type {
  DefinitionDiagnostic,
  DefinitionPath,
  DefinitionRef,
  DefinitionSource,
  Sha256Digest,
} from "@powerhousedao/shared/document-model";
import { z } from "zod";
import { toolingDiagnostics } from "../diagnostic-codes.js";

export const INDEX_ENTRY = "./indexes/index.ts";
export const PACKAGE_SOURCE = { specifier: "./package.json" } as const;
export const digestSchema = z.templateLiteral([
  "sha256:",
  z.string().regex(/^[0-9a-f]{64}$/),
]);
export const versionSchema = z.int().positive();
export const nameSchema = z.string().min(1);
export const idSchema = z.union([
  z.tuple([nameSchema, versionSchema, nameSchema]),
  z.tuple([nameSchema, nameSchema]),
]);
export const pathSchema = z.array(nameSchema).min(1);
export const restrictionSchema = z.strictObject({
  documentType: nameSchema,
  version: versionSchema,
  deny: z.array(pathSchema),
});

export const fieldSchema = z.looseObject({
  type: nameSchema,
  codec: nameSchema,
  nullable: z.boolean(),
  enumValues: z.array(nameSchema).min(1).optional(),
  enumOrder: z.array(nameSchema).min(1).optional(),
  scale: z.int().nonnegative().optional(),
  precision: versionSchema.optional(),
});
export const keySchema = fieldSchema.extend({
  name: nameSchema.optional(),
  direction: z.enum(["asc", "desc"]),
  nulls: z.enum(["skip", "first", "last"]),
});
export const dependencySchema = z.looseObject({
  alias: nameSchema,
  documentType: nameSchema,
  version: versionSchema,
  paths: z.array(pathSchema),
  kind: z
    .enum(["document", "drive-folder", "operations", "external"])
    .optional(),
  audiences: z.array(nameSchema).optional(),
  index: z.object({ name: nameSchema, planDigest: digestSchema }).optional(),
});
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const parameterSchema = fieldSchema.extend({
  required: z.boolean(),
  default: z.union([scalar, z.array(scalar)]).optional(),
  maxItems: versionSchema.optional(),
});
export const accessSchema = z.looseObject({
  audience: nameSchema.optional(),
  scope: z.literal("drive").optional(),
  require: z.literal("read").optional(),
  traversal: z.enum(["direct", "descendants"]).optional(),
  sources: z
    .record(
      nameSchema,
      z.object({ drive: nameSchema, folder: nameSchema.optional() }),
    )
    .optional(),
});
export const handleSchema = z.looseObject({
  formatVersion: z.literal(1),
  name: nameSchema,
  source: z.enum(["package", "model"]),
  kind: z.enum(["ordered", "text", "spatial", "vector", "hybrid"]),
  mode: z.enum([
    "document",
    "set",
    "item",
    "row",
    "group",
    "distinct",
    "union",
  ]),
  planDigest: digestSchema,
  key: z.array(keySchema),
  include: z.record(nameSchema, fieldSchema),
  itemId: z.union([fieldSchema, z.array(fieldSchema).min(1)]).optional(),
  scope: z.enum(["global", "local"]),
  dependencies: z.array(dependencySchema).min(1),
  documentType: nameSchema.optional(),
  version: versionSchema.optional(),
  packageName: nameSchema.optional(),
  access: accessSchema.optional(),
  parameters: z.record(nameSchema, parameterSchema).optional(),
  requiresComplete: z.boolean().optional(),
  limits: z.record(nameSchema, z.number().nonnegative()).optional(),
});

export type IndexSource = {
  readonly id: IndexId;
  readonly declaration: DefinitionSource;
  readonly plan: IndexHandle;
  readonly latestAliases?: readonly string[];
};

export type IndexSourceEvidence = {
  readonly formatVersion: 1;
  readonly files: readonly {
    readonly specifier: string;
    readonly digest: Sha256Digest;
  }[];
  readonly packages: readonly {
    readonly name: string;
    readonly version: string;
  }[];
};

export type IndexDeclarations = {
  readonly packageName: string;
  readonly packageVersion?: string;
  readonly entry?: DefinitionSource;
  readonly plans: readonly IndexSource[];
  readonly restrictions: readonly z.infer<typeof restrictionSchema>[];
  readonly exportsRestrictions: boolean;
  readonly sourceEvidence: IndexSourceEvidence;
};

export function compareIds(a: IndexId, b: IndexId): number {
  return (
    compareCodeUnits(a[0], b[0]) ||
    a.length - b.length ||
    (a.length === 3 && b.length === 3
      ? a[1] - b[1] || compareCodeUnits(a[2], b[2])
      : compareCodeUnits(String(a[1]), String(b[1])))
  );
}

export function validIndexName(name: string): boolean {
  return (
    /^[_a-zA-Z][_a-zA-Z0-9]*$/.test(name) &&
    !name.startsWith("__") &&
    !Object.hasOwn(Object.prototype, name) &&
    !["default", "prototype", "then"].includes(name)
  );
}

export function readPlan(value: unknown): IndexHandle | undefined {
  let data: unknown;
  try {
    data = JSON.parse(canonicalJson(value));
  } catch {
    return undefined;
  }
  const parsed = handleSchema.safeParse(data);
  if (!parsed.success || !verifyIndexDigest(data)) return undefined;
  const plan: IndexHandle = parsed.data;
  if (!validIndexName(plan.name)) return undefined;
  if (
    plan.source === "model" &&
    (!plan.documentType ||
      !plan.version ||
      plan.packageName ||
      !plan.dependencies.every(
        (d) =>
          d.documentType === plan.documentType && d.version === plan.version,
      ))
  )
    return undefined;
  if (plan.source === "package" && (plan.documentType || plan.version))
    return undefined;
  for (const field of plan.key) {
    if (
      field.enumOrder &&
      canonicalJson([...field.enumOrder].sort()) !==
        canonicalJson([...(field.enumValues ?? [])].sort())
    )
      return undefined;
  }
  return plan;
}

export function readModelIndexes(
  value: unknown,
  source: DefinitionSource,
  definition: DefinitionRef,
  path: DefinitionPath,
  module: ModelModuleSource,
): {
  indexes: Readonly<Record<string, IndexHandle>>;
  diagnostics: DefinitionDiagnostic[];
} {
  const diagnostics: DefinitionDiagnostic[] = [];
  const indexes: Record<string, IndexHandle> = {};
  if (value === undefined) return { indexes, diagnostics };
  const map = snapshotRecord(value, undefined, path);
  if (!map.ok) {
    diagnostics.push(
      toolingDiagnostics.create({
        code: "PH-DM-INDEX-EXPORT",
        source,
        definition,
        path: map.path,
        message:
          "The materialized module's indexes must be a plain record of data properties.",
        repair:
          "Export family.at(version) or the unmodified module returned by materialize.",
      }),
    );
    return { indexes, diagnostics };
  }
  for (const [name, entry] of Object.entries(map.value)) {
    const plan = readPlan(entry);
    if (
      !plan ||
      plan.source !== "model" ||
      plan.name !== name ||
      plan.version !== definition.version ||
      plan.documentType !== definition.key
    ) {
      diagnostics.push(
        toolingDiagnostics.create({
          code:
            plan?.name !== undefined && plan.name !== name
              ? "PH-DM-INDEX-EXPORT"
              : "PH-DM-INDEX-SOURCE",
          source,
          definition,
          path: [...path, name],
          message: `The plan for ${name} does not match its name, format, digest or exact model version.`,
          expected: canonicalJson([definition.key, definition.version, name]),
          repair:
            "Regenerate the module from this version's definition and export it without replacing its indexes.",
        }),
      );
      continue;
    }
    try {
      validateModelIndex(plan, module);
      indexes[name] = plan;
    } catch (error) {
      if (!(error instanceof ModelIndexError)) throw error;
      diagnostics.push(
        toolingDiagnostics.create({
          code: error.code,
          source,
          definition,
          path: [...path, name, ...error.path],
          message: error.message,
          repair: error.repair,
        }),
      );
    }
  }
  return { indexes: Object.freeze(indexes), diagnostics };
}
