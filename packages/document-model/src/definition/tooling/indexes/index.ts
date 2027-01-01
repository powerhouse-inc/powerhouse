export {
  checkMigrationSourcePaths,
  modelIndexExportName,
  hasManagedIndexSources,
} from "./discovery.js";
export { verifyIndexDeclarations } from "./declarations.js";
export { verifyIndexExports } from "./targets.js";
export {
  createIndexManifest,
  catalogDigest,
  indexManifestDigest,
} from "./catalog.js";
export { parseIndexManifest } from "./manifest.js";
export { compareIndexManifests } from "./comparison.js";
export { reviewProjectIndexes, type IndexReviewOptions } from "./review.js";
export {
  compareIndexRelease,
  indexRevisionHistory,
  parseIndexReleaseHistory,
} from "./history.js";
export {
  definitionInspectionSchemaV4,
  definitionCheckSchemaV3,
  indexPreviewSchemaV1,
  indexExplanationSchemaV1,
  parseDefinitionInspectionReport,
  parseDefinitionCheckReport,
  parseIndexPreviewReport,
  parseIndexExplanationReport,
} from "./reports.js";
export {
  indexReleaseHistorySchemaV1,
  indexManifestSchemaV1,
  indexBaselineSchemaV1,
  indexDeploymentProfileSchemaV1,
  type IndexDeploymentProfile,
} from "./schemas.js";
export {
  indexMigrationSchemaV1,
  parseIndexMigrationReport,
  type IndexMigrationReport,
} from "./migration-schema.js";
export type {
  IndexDeclarations,
  IndexSource,
  IndexSourceEvidence,
} from "./contract.js";
export type {
  IndexAbsence,
  IndexChange,
  IndexComparison,
  IndexCoverage,
  IndexHistoryEntry,
  IndexInspection,
  IndexManifest,
  IndexManifestPlan,
  IndexOperator,
  IndexTrace,
  IndexPublication,
  IndexReleaseHistory,
  IndexReview,
  IndexSubgraph,
} from "./types.js";
