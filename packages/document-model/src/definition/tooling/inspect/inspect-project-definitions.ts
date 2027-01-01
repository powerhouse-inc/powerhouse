import type {
  DefinitionDiagnostic,
  Sha256Digest,
} from "@powerhousedao/shared/document-model";
import type { NormalizedDocumentModelArtifact } from "../adapters/types.js";
import { servedSpecification } from "../report/served-specification.js";
import {
  compareArtifacts,
  definitionStatus,
  sortedUniqueDiagnostics,
} from "../report/status.js";
import { logicalCollisionDiagnostics } from "../report/logical-collisions.js";
import type { LoadedDefinitionProject } from "../report/types.js";
import { inspectIndex } from "../indexes/description.js";
import {
  reviewProjectIndexes,
  type IndexReviewOptions,
} from "../indexes/review.js";
import type { IndexInspection, IndexReview } from "../indexes/types.js";
import { inspectDiagnostics } from "./diagnostic-codes.js";
import type {
  DefinitionInspectionReport,
  DefinitionInspectionSelection,
  DocumentModelFamilyInspection,
  DocumentModelInspection,
} from "./types.js";

/** Keeps the capped `expected` text from cutting a key in half. */
const MAX_LISTED = 20;

function inspection(
  artifact: NormalizedDocumentModelArtifact,
  indexes: readonly IndexInspection[],
): DocumentModelInspection | undefined {
  const served = servedSpecification(artifact);
  if (served === undefined) return undefined;
  const { specification } = served;
  return {
    version: artifact.version,
    indexes,
    source: artifact.source,
    scopes: {
      global: specification.state.global.root.name,
      local: specification.state.local.root?.name ?? null,
    },
    modules: specification.modules.map((module) => ({
      key: module.key,
      name: module.name,
      operations: module.operations.map((operation) => ({
        key: operation.key,
        name: operation.name,
        actionType: operation.actionType,
        scope: operation.scope,
        input: operation.input?.name ?? null,
        errors: operation.errors.map(({ key, code }) => ({ key, code })),
      })),
    })),
    scalars: specification.scalars.map(({ name, implementation }) => ({
      name,
      implementation,
    })),
    types: specification.types.map(({ name }) => name),
  };
}

/** Artifacts that carry one definition, and so one digest, form one family. */
function families(
  artifacts: readonly NormalizedDocumentModelArtifact[],
  review: IndexReview,
): readonly DocumentModelFamilyInspection[] {
  const grouped = new Map<
    Sha256Digest,
    {
      readonly first: NormalizedDocumentModelArtifact;
      readonly versions: DocumentModelInspection[];
    }
  >();
  for (const artifact of artifacts) {
    const indexes =
      review.manifest?.plans
        .filter(
          ({ id }) =>
            id.length === 3 &&
            id[0] === artifact.documentType &&
            id[1] === artifact.version,
        )
        .map(inspectIndex) ?? [];
    const version = inspection(artifact, indexes);
    if (version === undefined) continue;
    const family = grouped.get(artifact.digest);
    if (family === undefined) {
      grouped.set(artifact.digest, { first: artifact, versions: [version] });
    } else {
      family.versions.push(version);
    }
  }
  return [...grouped.values()].map(({ first, versions }) => ({
    documentType: first.documentType,
    name: first.definition.model.name,
    extension: first.definition.model.extension,
    digest: first.digest,
    compatibility: first.definition.compatibility,
    versions,
  }));
}

function unknownSelection(
  selection: DefinitionInspectionSelection,
  artifacts: readonly NormalizedDocumentModelArtifact[],
): DefinitionDiagnostic {
  const available = [
    ...new Set(
      artifacts.map(
        ({ documentType, version }) => `${documentType}@${version}`,
      ),
    ),
  ];
  const listed =
    available.length <= MAX_LISTED
      ? available.join(", ")
      : `${available.slice(0, MAX_LISTED).join(", ")}, and ${available.length - MAX_LISTED} more`;
  const selected = `${selection.documentType}@${selection.version}`;
  return inspectDiagnostics.create({
    code: "PH-INSPECT-SELECTION-UNKNOWN",
    path: ["selection"],
    message: `No model of this package serves ${selected}.`,
    expected: available.length === 0 ? "a package with a model" : listed,
    received: selected,
    repair:
      available.length === 0
        ? "Add a document model to the package: a stored <name>/<name>.json, or a <name>/index.ts under the models directory."
        : `Inspect one of: ${listed}.`,
  });
}

/**
 * @experimental Describes the loaded models without running checks. With a
 * selection it answers for that model only, and adds its full definition
 * when exactly one model serves it.
 */
export function inspectProjectDefinitions(
  project: LoadedDefinitionProject,
  options: {
    readonly selection?: DefinitionInspectionSelection;
    readonly indexes?: IndexReviewOptions;
  } = {},
): DefinitionInspectionReport {
  const artifacts = [...project.artifacts].sort(compareArtifacts);
  const review =
    project.indexReview ?? reviewProjectIndexes(project, options.indexes);
  const { manifest } = review;
  const { selection } = options;
  const selected =
    selection === undefined
      ? artifacts
      : artifacts.filter(
          ({ documentType, version }) =>
            documentType === selection.documentType &&
            version === selection.version,
        );
  const issues = [...project.diagnostics, ...review.diagnostics];
  if (selection) {
    // A definition error can prevent the requested version from materializing.
    const failed = issues.some(
      ({ definition, severity }) =>
        severity === "error" &&
        definition?.kind === "document-model" &&
        definition.key === selection.documentType &&
        definition.version === selection.version,
    );
    if (selected.length)
      issues.push(...logicalCollisionDiagnostics(project.sourceSet, selected));
    else if (!failed) issues.push(unknownSelection(selection, artifacts));
  }
  const diagnostics = sortedUniqueDiagnostics(issues);
  return {
    kind: "powerhouse.definition-inspection",
    formatVersion: 4,
    status: definitionStatus({
      ...(project.skipReason !== undefined && {
        skipReason: project.skipReason,
      }),
      definitions: manifest ? [...artifacts, manifest] : artifacts,
      diagnostics,
    }),
    sourceSet: project.sourceSet,
    families: families(selected, review),
    ...(manifest && { catalogDigest: manifest.catalogDigest }),
    ...(selection === undefined && {
      packageIndexes:
        manifest?.plans.filter(({ id }) => id.length === 2).map(inspectIndex) ??
        [],
      indexRestrictions: manifest?.restrictions ?? [],
      publications: manifest?.publications ?? [],
      changes: review.changes,
    }),
    diagnostics,
    ...(selection !== undefined &&
      selected.length === 1 && { definition: selected[0].definition }),
  };
}
