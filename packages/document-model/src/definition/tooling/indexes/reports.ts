import { checkDocumentModelDefinitionShape } from "@powerhousedao/shared/definition/internal";
import {
  canonicalDigest,
  canonicalJson,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import type {
  DefinitionCheckReport,
  DefinitionDiagnostic,
} from "@powerhousedao/shared/document-model";
import { z } from "zod";
import type { DefinitionInspectionReport } from "../report/inspection.js";
import { definitionStatus } from "../report/status.js";
import {
  compareIds,
  dependencySchema,
  digestSchema,
  keySchema,
  nameSchema,
  restrictionSchema,
  versionSchema,
} from "./contract.js";
import { compareChanges } from "./comparison.js";
import { checkIndexInventory } from "./manifest.js";
import { bindingTarget, comparePublications } from "./publications.js";
import {
  changeActions,
  type IndexInspection,
  type IndexChange,
  type IndexPublication,
} from "./types.js";
import type { IndexExplanationReport, IndexPreviewReport } from "./preview.js";
import {
  changeSchema,
  inspectionEntry,
  operatorSchema,
  traceSchema,
  jsonSchema,
  publicationSchema,
  requiredFeatures,
  signatureSchema,
  sourceSchema,
  specifierSchema,
} from "./schemas.js";

const names = z.array(nameSchema);
const count = z.int().nonnegative();
const path = z.array(z.union([z.string(), count]));
const map = z.record(z.string(), z.unknown());
const ref = z.looseObject({
  kind: z.enum(["document-model", "subgraph", "scalar", "package"]),
  key: z.string(),
  version: versionSchema.optional(),
});
const diagnostic = z.looseObject({
  code: z.string().regex(/^PH-/u),
  severity: z.enum(["error", "warning"]),
  phase: z.enum([
    "configuration",
    "import",
    "definition",
    "composition",
    "authorization",
    "typecheck",
    "package",
    "replay",
  ]),
  path,
  message: nameSchema,
  repair: nameSchema,
  definition: ref.optional(),
  source: sourceSchema.optional(),
  received: z.string().optional(),
  expected: z.string().optional(),
  related: z
    .array(
      z.looseObject({
        path,
        source: sourceSchema.optional(),
        message: nameSchema,
      }),
    )
    .optional(),
});
const sourceSet = z.looseObject({
  origin: z.enum(["discovery", "request"]),
  documentModelsDir: specifierSchema,
  digest: digestSchema,
  sources: z.array(sourceSchema),
  stored: z.array(sourceSchema),
});
const common = {
  requiredFeatures,
  diagnostics: z.array(diagnostic),
  sourceSet,
  status: z.enum(["ok", "invalid", "failed", "skipped"]),
};
const identity = z.enum(["derived-v1", "explicit-schema-first"]);
const serialization = z.enum(["canonical-v1", "explicit-schema-first"]);
const check = z.looseObject({
  ...common,
  kind: z.literal("powerhouse.definition-check"),
  formatVersion: z.literal(3),
  profile: z.enum(["edit", "release"]),
  definitions: z.array(
    ref.extend({
      source: sourceSchema,
      digest: digestSchema.optional(),
      compatibility: z
        .looseObject({
          identity,
          serialization,
          paths: z.looseObject({ ids: names, names, serialization: names }),
        })
        .optional(),
    }),
  ),
  summary: z.looseObject({ errors: count, warnings: count }),
  skipReason: z.literal("no-document-models").optional(),
  indexRequirements: z
    .looseObject({
      audiences: names,
      capabilities: names,
      publications: z.array(z.tuple([nameSchema, nameSchema])),
      limits: z.record(nameSchema, z.number().nonnegative()),
    })
    .optional(),
});
const operation = z.looseObject({
  key: z.string(),
  name: z.string().nullable(),
  actionType: z.string(),
  scope: z.enum(["global", "local", "document"]),
  input: z.string().nullable(),
  errors: z.array(
    z.looseObject({ key: z.string(), code: z.string().nullable() }),
  ),
});
const version = z.looseObject({
  version: versionSchema,
  source: sourceSchema,
  indexes: z.array(inspectionEntry),
  scopes: z.looseObject({ global: nameSchema, local: nameSchema.nullable() }),
  modules: z.array(
    z.looseObject({
      key: z.string(),
      name: z.string(),
      operations: z.array(operation),
    }),
  ),
  scalars: z.array(
    z.looseObject({ name: nameSchema, implementation: nameSchema }),
  ),
  types: names,
});
const family = z.looseObject({
  documentType: nameSchema,
  name: nameSchema,
  extension: z.string(),
  digest: digestSchema,
  compatibility: z.looseObject({
    identity,
    serialization,
    scalarCoercion: z.literal("catalog-v1"),
  }),
  versions: z.array(version).min(1),
});
const inspectionBase = z.looseObject({
  ...common,
  kind: z.literal("powerhouse.definition-inspection"),
  formatVersion: z.literal(4),
  families: z.array(family),
  catalogDigest: digestSchema.optional(),
});
const inspection = z.union([
  inspectionBase.extend({
    packageIndexes: z.array(inspectionEntry),
    publications: z.array(publicationSchema),
    changes: z.array(changeSchema),
    indexRestrictions: z.array(restrictionSchema).optional(),
    definition: z.never().optional(),
  }),
  inspectionBase.extend({
    families: z.array(family).max(1),
    definition: z
      .looseObject({
        kind: z.literal("powerhouse.document-model"),
        formatVersion: z.literal(1),
        model: map,
        compatibility: map,
        specifications: z.array(map),
      })
      .optional(),
    packageIndexes: z.never().optional(),
    publications: z.never().optional(),
    changes: z.never().optional(),
    indexRestrictions: z.never().optional(),
    subgraphs: z.never().optional(),
  }),
]);
const offline = {
  formatVersion: z.literal(1),
  requiredFeatures,
  diagnostics: z.array(diagnostic),
};
const failure = {
  status: z.enum(["unsupported", "invalid"]),
  error: map.optional(),
  diagnostics: z.array(diagnostic).min(1),
};
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const hit = z.looseObject({
  key: z.array(scalar),
  documentId: nameSchema.optional(),
  branch: nameSchema.optional(),
  itemId: z.union([nameSchema, names]).optional(),
  value: map.optional(),
  arm: count.optional(),
  score: z.number().optional(),
  distance: z.number().optional(),
});
const previewBase = z.looseObject({
  ...offline,
  kind: z.literal("powerhouse.index-preview"),
});
const preview = z.union([
  previewBase.extend({
    status: z.literal("ok"),
    entries: z.array(hit),
    skipped: z.array(z.looseObject({ path, reason: nameSchema })),
  }),
  previewBase.extend({
    ...failure,
    entries: z.never().optional(),
    skipped: z.never().optional(),
  }),
]);
const explanationBase = z.looseObject({
  ...offline,
  kind: z.literal("powerhouse.index-explanation"),
});
const explanation = z.union([
  explanationBase.extend({
    status: z.literal("ok"),
    planDigest: digestSchema,
    normalized: map,
    order: z.looseObject({
      key: z.array(keySchema),
      direction: z.enum(["asc", "desc"]),
      tieBreakers: names,
    }),
    hit: signatureSchema,
    dependencies: z.array(dependencySchema),
    steps: z.array(z.looseObject({ operation: nameSchema })),
    operators: z.array(operatorSchema),
    trace: traceSchema.optional(),
    requiredCapabilities: names,
    host: map,
  }),
  explanationBase.extend({
    ...failure,
    planDigest: z.never().optional(),
    normalized: z.never().optional(),
    steps: z.never().optional(),
    trace: z.never().optional(),
  }),
]);

export const definitionInspectionSchemaV4 = jsonSchema(
  inspection,
  "powerhouse.definition-inspection v4",
);
export const definitionCheckSchemaV3 = jsonSchema(
  check,
  "powerhouse.definition-check v3",
);
export const indexPreviewSchemaV1 = jsonSchema(
  preview,
  "powerhouse.index-preview v1",
);
export const indexExplanationSchemaV1 = jsonSchema(
  explanation,
  "powerhouse.index-explanation v1",
);

function decode<T>(schema: z.ZodType, value: unknown): T {
  const data: unknown = JSON.parse(canonicalJson(value));
  schema.parse(data);
  return data as T;
}

function consistent(condition: boolean) {
  if (!condition)
    throw new TypeError(
      "The report's status, diagnostics or checked inventory disagree.",
    );
}

function sorted<T>(items: readonly T[], compare: (a: T, b: T) => number) {
  return items.every((item, i) => !i || compare(items[i - 1], item) < 0);
}

function equal(a: unknown, b: unknown) {
  return canonicalJson(a) === canonicalJson(b);
}

function checkInspectedPlans(
  entries: readonly IndexInspection[],
  publications?: readonly IndexPublication[],
  changes?: readonly IndexChange[],
) {
  const packageName =
    entries.at(0)?.handle.specifier.replace(/\/document-models$/u, "") ?? "";
  const plans = new Map<string, IndexInspection>();
  const pending = new Map<string, string>();
  for (const entry of entries) {
    const { signature, id, hit, kind, key, include, parameters } = entry;
    checkIndexInventory(entry, entry.sources, packageName);
    const logical = canonicalJson(id);
    consistent(
      !plans.has(logical) &&
        signature.kind === kind &&
        (signature.search?.kind ?? "ordered") === kind &&
        signature.mode === hit.kind &&
        equal(signature.key, key) &&
        equal(signature.include, include) &&
        equal(signature.parameters ?? {}, parameters),
    );
    plans.set(logical, entry);
    pending.set(logical, entry.planDigest);
  }
  if (!publications || !changes) return;
  consistent(
    sorted(publications, comparePublications) &&
      sorted(changes, compareChanges),
  );
  for (const {
    subgraph,
    coordinate,
    binding,
    target,
    positions,
    wireNames,
    codecs,
  } of publications) {
    const entry = plans.get(canonicalJson(target));
    consistent(
      entry !== undefined &&
        binding.planDigest === entry.planDigest &&
        equal(bindingTarget(binding, packageName), target) &&
        coordinate === `${binding.typeName}.${binding.fieldName}` &&
        entry.key.length === wireNames.length &&
        equal(binding.keyNames, wireNames) &&
        equal(
          positions,
          entry.key.map((_, i) => i),
        ) &&
        equal(
          codecs,
          entry.key.map((k) => k.codec),
        ),
    );
    pending.set(
      canonicalJson([target, subgraph, coordinate]),
      canonicalDigest(binding),
    );
  }
  for (const item of changes) {
    const {
      id,
      publication,
      change,
      beforeDigest,
      afterDigest,
      actions,
      causes,
      dependents,
    } = item;
    const key = canonicalJson(publication ? [id, ...publication] : id);
    consistent(
      sorted(causes, compareCodeUnits) &&
        sorted(dependents, compareIds) &&
        equal(
          actions,
          changeActions.filter((action) => actions.includes(action)),
        ),
    );
    if (change === "removed") {
      consistent(
        !pending.has(key) &&
          typeof beforeDigest === "string" &&
          afterDigest === null,
      );
      continue;
    }
    consistent(pending.get(key) === afterDigest && pending.delete(key));
    if (change === "unverified")
      consistent(
        beforeDigest === undefined && equal(actions, ["verifyBaseline"]),
      );
    else if (change === "added") consistent(beforeDigest === null);
    else consistent(typeof beforeDigest === "string");
    if (change === "unchanged")
      consistent(
        !actions.length && !causes.length && beforeDigest === afterDigest,
      );
  }
  consistent(pending.size === 0);
}

export function parseDefinitionCheckReport(
  value: unknown,
): DefinitionCheckReport {
  const report = decode<DefinitionCheckReport>(check, value);
  const {
    definitions,
    diagnostics,
    skipReason,
    status,
    summary,
    indexRequirements,
  } = report;
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  consistent(
    summary.errors === errors &&
      summary.warnings === diagnostics.length - errors &&
      status === definitionStatus({ definitions, diagnostics, skipReason }) &&
      (status === "skipped") === (skipReason !== undefined),
  );
  if (indexRequirements) {
    const packages = definitions.filter(
      (d) => d.kind === "package" && d.source.specifier === "./package.json",
    );
    consistent(packages.length === 1 && packages[0].digest !== undefined);
  }
  return report;
}

export function parseDefinitionInspectionReport(
  value: unknown,
): DefinitionInspectionReport {
  const report = decode<DefinitionInspectionReport>(inspection, value);
  const {
    families,
    diagnostics,
    status,
    definition,
    catalogDigest,
    packageIndexes,
    publications,
    changes,
  } = report;
  const definitions: unknown[] = [
    ...families,
    ...(catalogDigest ? [catalogDigest] : []),
  ];
  if (
    "subgraphs" in report &&
    Array.isArray(report.subgraphs) &&
    report.subgraphs.length
  )
    definitions.push(report.subgraphs);
  consistent(
    status ===
      definitionStatus({
        definitions,
        diagnostics,
        ...(status === "skipped" && { skipReason: "no-document-models" }),
      }),
  );
  if (definition) {
    consistent(
      families.length === 1 &&
        families[0].versions.length === 1 &&
        checkDocumentModelDefinitionShape(definition).length === 0 &&
        canonicalDigest(definition) === families[0].digest &&
        definition.model.documentType === families[0].documentType,
    );
  } else if (status === "ok" || status === "skipped") {
    consistent(!!packageIndexes && !!publications && !!changes);
  }
  for (const family of families) {
    for (const version of family.versions) {
      for (const entry of version.indexes)
        consistent(
          canonicalJson(entry.id) ===
            canonicalJson([family.documentType, version.version, entry.name]),
        );
    }
  }
  for (const entry of packageIndexes ?? [])
    consistent(entry.id.length === 2 && entry.id[1] === entry.name);
  if (status === "ok") {
    const groups = [
      ...families.flatMap((family) =>
        family.versions.map((version) => version.indexes),
      ),
      packageIndexes ?? [],
    ];
    consistent(
      groups.every((group) =>
        sorted(group, (a, b) => compareIds(a.id, b.id)),
      ) &&
        families.every((family) =>
          sorted(family.versions, (a, b) => a.version - b.version),
        ),
    );
    checkInspectedPlans(groups.flat(), publications, changes);
  }
  if (
    packageIndexes &&
    (packageIndexes.length ||
      publications?.length ||
      report.indexRestrictions?.length ||
      families.some((f) => f.versions.some((v) => v.indexes.length)))
  )
    consistent(catalogDigest !== undefined);
  return report;
}

function checkOffline<
  T extends { status: string; diagnostics: readonly DefinitionDiagnostic[] },
>(report: T): T {
  const errors = report.diagnostics.filter((d) => d.severity === "error");
  consistent((report.status === "ok") === (errors.length === 0));
  if (report.status === "unsupported")
    consistent(errors.some((e) => e.code === "PH-DM-INDEX-CAPABILITY"));
  return report;
}

export function parseIndexPreviewReport(value: unknown) {
  return checkOffline(decode<IndexPreviewReport>(preview, value));
}
export function parseIndexExplanationReport(value: unknown) {
  return checkOffline(decode<IndexExplanationReport>(explanation, value));
}
