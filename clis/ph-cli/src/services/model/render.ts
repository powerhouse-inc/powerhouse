import type {
  DefinitionCheckReport,
  DefinitionCheckSkipReason,
  DefinitionDiagnostic,
} from "@powerhousedao/shared/document-model";
import {
  type DefinitionInspectionReport,
  type DocumentModelInspection,
  type IndexInspection,
  formatDefinitionDiagnostic,
  formatDefinitionSource,
  type SubgraphInspection,
  type SubgraphInspectionReport,
} from "document-model/tooling";

const SKIP_REASONS: Readonly<Record<DefinitionCheckSkipReason, string>> = {
  "no-document-models": "The models directory holds no document model",
};

const plural = (count: number, noun: string, nouns = `${noun}s`) =>
  `${count} ${count === 1 ? noun : nouns}`;

function statusLine(
  report: DefinitionCheckReport | DefinitionInspectionReport,
  counted: string,
): string {
  const { documentModelsDir, sources, stored } = report.sourceSet;
  return `${report.status}: ${counted} (${documentModelsDir}: ${plural(sources.length, "model entry", "model entries")}, ${plural(stored.length, "stored model")})`;
}

function skipped(reason: DefinitionCheckSkipReason | undefined): string[] {
  if (reason === undefined) return [];
  return [`${SKIP_REASONS[reason]}, so nothing was checked.`];
}

function diagnosticLines(
  diagnostics: readonly DefinitionDiagnostic[],
): string[] {
  const errors = diagnostics.filter(
    ({ severity }) => severity === "error",
  ).length;
  return [
    ...diagnostics.map(formatDefinitionDiagnostic),
    `${plural(errors, "error")}, ${plural(diagnostics.length - errors, "warning")}`,
  ];
}

export function renderCheckReport(report: DefinitionCheckReport): string {
  return [
    statusLine(report, plural(report.definitions.length, "definition")),
    ...skipped(report.skipReason),
    ...report.definitions.map(
      ({ kind, key, version, source }) =>
        `  ${kind} ${key}${version === undefined ? "" : ` v${version}`} ${formatDefinitionSource(source)}`,
    ),
    ...(report.indexRequirements
      ? [
          `  index capabilities ${report.indexRequirements.capabilities.join(", ") || "none"}`,
          `  audiences ${report.indexRequirements.audiences.join(", ") || "none"}`,
          ...report.indexRequirements.publications.map(
            ([name, coordinate]) => `  publication ${name}.${coordinate}`,
          ),
          ...Object.entries(report.indexRequirements.limits).map(
            ([name, value]) => `  limit ${name} ${value}`,
          ),
        ]
      : []),
    ...diagnosticLines(report.diagnostics),
  ].join("\n");
}

type FamilyInspection = DefinitionInspectionReport["families"][number];

function operationLine(
  operation: DocumentModelInspection["modules"][number]["operations"][number],
): string {
  const errors = operation.errors.map(({ key, code }) =>
    code === null ? key : `${key} (${code})`,
  );
  return [
    `      ${operation.actionType}`,
    operation.scope,
    `input ${operation.input ?? "none"}`,
    ...(errors.length === 0 ? [] : [`errors ${errors.join(", ")}`]),
  ].join("  ");
}

function indexLines(entry: IndexInspection): string[] {
  const coverage = entry.coverage.map(
    (c) =>
      `${c.documentType}@${c.coveredVersions.join(",")}${
        c.inventory === "unknown"
          ? " (external inventory unknown)"
          : c.uncoveredVersions.length
            ? ` (uncovered ${c.uncoveredVersions.join(", ")})`
            : ""
      }`,
  );
  return [
    `    index ${entry.name}  ${entry.kind} ${entry.hit.kind}  ${entry.scope}`,
    `      declaration ${formatDefinitionSource(entry.declaration)}`,
    `      import ${entry.handle.exportPath.join(".")} from ${entry.handle.specifier}`,
    `      key ${entry.key.map((k) => `${k.type} ${k.direction} nulls ${k.nulls}`).join(", ") || "none"}`,
    ...coverage.map((c) => `      covers ${c}`),
    ...(entry.access.audience
      ? [`      audience ${entry.access.audience}`]
      : []),
    `      example ${JSON.stringify(entry.example)}`,
  ];
}

function versionLines(
  documentType: string,
  model: DocumentModelInspection,
): string[] {
  return [
    `  ${documentType}@${model.version}`,
    `    source ${formatDefinitionSource(model.source)}`,
    `    scopes global ${model.scopes.global}, local ${model.scopes.local ?? "none"}`,
    `    scalars ${
      model.scalars.length === 0
        ? "none"
        : model.scalars
            .map(({ name, implementation }) => `${name} (${implementation})`)
            .join(", ")
    }`,
    ...model.modules.flatMap((module) => [
      `    module ${module.name}`,
      ...module.operations.map(operationLine),
    ]),
    ...model.indexes.flatMap(indexLines),
  ];
}

function familyLines(family: FamilyInspection): string[] {
  const { identity, scalarCoercion, serialization } = family.compatibility;
  return [
    `${family.documentType} ${family.name} (${family.extension})`,
    `  digest ${family.digest}`,
    `  compatibility identity ${identity}, scalar coercion ${scalarCoercion}, serialization ${serialization}`,
    ...family.versions.flatMap((model) =>
      versionLines(family.documentType, model),
    ),
  ];
}

function subgraphLines(subgraph: SubgraphInspection): string[] {
  if (subgraph.style === "legacy") {
    return [
      `  ${subgraph.name ?? "(unnamed)"} legacy subgraph ${formatDefinitionSource(subgraph.source)}`,
    ];
  }
  return [
    `  ${subgraph.name} ${formatDefinitionSource(subgraph.source)}`,
    `    digest ${subgraph.digest}`,
    `    entries ${subgraph.entries.join(", ")}`,
    `    types ${subgraph.types.length === 0 ? "none" : subgraph.types.join(", ")}`,
  ];
}

export function renderInspectionReport(
  report: DefinitionInspectionReport | SubgraphInspectionReport,
): string {
  return [
    statusLine(
      report,
      plural(
        report.families.reduce((sum, { versions }) => sum + versions.length, 0),
        "model",
      ),
    ),
    ...(report.status === "skipped"
      ? [
          "The models directory holds no document model, so there is nothing to inspect.",
        ]
      : []),
    ...report.families.flatMap(familyLines),
    ...(report.catalogDigest ? [`catalog ${report.catalogDigest}`] : []),
    ...(report.packageIndexes ?? []).flatMap(indexLines),
    ...(report.indexRestrictions ?? []).map(
      (r) =>
        `  restricted ${r.documentType}@${r.version}  ${r.deny.map((p) => p.join(".")).join(", ")}`,
    ),
    ...(report.publications ?? []).map(
      (p) =>
        `  publication ${p.subgraph}.${p.coordinate}  ${JSON.stringify(p.target)}  ${p.wireNames.join(", ")}`,
    ),
    ...(report.changes ?? []).map(
      (c) =>
        `  ${c.change} ${c.publication?.join(".") ?? JSON.stringify(c.id)}${c.actions.length ? `  ${c.actions.join(", ")}` : ""}`,
    ),
    ...(report.definition === undefined
      ? []
      : ["The full definition of this model is in --json, as `definition`."]),
    ...("subgraphs" in report
      ? [
          `subgraphs: ${report.subgraphs.length}`,
          ...report.subgraphs.flatMap(subgraphLines),
        ]
      : []),
    ...diagnosticLines(report.diagnostics),
  ].join("\n");
}
