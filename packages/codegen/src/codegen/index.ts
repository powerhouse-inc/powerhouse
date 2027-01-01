export * from "./features.js";
export * from "./generate-hosts.js";
export * from "./generate.js";
export * from "./get-version.js";
export { checkIndexSelectorEntry } from "./index-selectors/check-entry.js";
export {
  compileIndexSelectors,
  type CompileIndexSelectorsInput,
  type CompiledIndexSelectors,
} from "./index-selectors/index.js";
export {
  bindModelIndexSelectors,
  type BoundIndexSelectors,
} from "./index-selectors/bind.js";
export * from "./install-added-dependencies.js";
export * from "./kysely.js";
export * from "./migrate.js";
export { assertVersionedDocumentModels } from "./migrate-layout-floor.js";
export {
  assertDocumentModelBarrelsWritable,
  regenerateDocumentModelBarrels,
} from "./document-model-generation.js";
export {
  migrateDocumentModel,
  type DocumentModelMigration,
  type DocumentModelMigrationFile,
  type DocumentModelMigrationRefusal,
  type DocumentModelMigrationReference,
  type DocumentModelMigrationReferenceKind,
} from "./document-model-migration.js";
export {
  migrateRecordFormErrors,
  type RecordedError,
  type RecordFormErrorsMigration,
} from "./document-model-migration/record-form-errors.js";
export {
  storedSpecification,
  type StoredSpecification,
} from "./document-model-migration/stored-specification.js";
export {
  generateAllSubgraphs,
  generateSubgraph,
  generateSubgraphDir,
} from "./subgraph-generation.js";
export {
  indexMigrationMappings,
  indexMigrationFixtures,
  type IndexMigrationMapping,
  type IndexMigrationFixtures,
} from "./subgraph-migration/index-inputs.js";
export {
  inspectLegacyIndexSources,
  type LegacyIndexExport,
  type LegacyIndexSource,
  type LegacyIndexField,
} from "./subgraph-migration/index-inventory.js";
export {
  castResolverTypeErrors,
  migrateSubgraph,
  type ProjectTypeCheck,
  type ProjectTypeError,
  projectTypeErrors,
  resolverCallErrors,
  typeErrorMessage,
  sortedSchemaText,
  type SubgraphMigration,
  type SubgraphMigrationFile,
  type ResolverTypeError,
  type SubgraphMigrationRefusal,
} from "./subgraph-migration.js";
export * from "./types.js";
export * from "./utils.js";
export {
  type ScaffoldedDocumentModel,
  type ScaffoldDocumentModelArgs,
} from "../file-builders/scaffold/document-model.js";
export type {
  GenerateEditorRequest,
  GeneratedDocumentModels,
  GeneratedEditors,
  ModelGeneration,
  RegisteredDocumentModel,
} from "./model-generation.js";
export { modelGeneration } from "./document-model-generation.js";

export {
  generateAllDocumentModels,
  generateEditor,
  generateAllEditors,
} from "./project-generation.js";
