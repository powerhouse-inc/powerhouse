// Compiler, DSL and subgraph pieces for document-model's tooling. Not part of
// the authoring API: names here change without notice.
export {
  type ModelCreation,
  modelCreationScope,
} from "./kernel/model-creation.js";
export { deriveDefinitionId } from "./compiler/identity.js";
export { serializeAndValidateInitialValue } from "./compiler/initial-value.js";
export { definitionModuleMismatch } from "./compiler/module-definition.js";
export {
  PLATFORM_ACTION_TYPES,
  deriveDocumentModelNames,
  deriveDocumentModelSymbolNames,
} from "./compiler/naming.js";
export { assignStoredSegments } from "./compiler/segments.js";
export { scalarReferences } from "./compiler/stored-scalar.js";
export { checkDocumentModelDefinitionShape } from "./compiler/wire-shape.js";
export { createScalarField } from "./dsl/field-options.js";
export {
  deriveErrorCode,
  isScreamingSnakeCase,
} from "./dsl/operation-error.js";
export { builtInScalarFactories } from "./dsl/scalar-fields.js";
export type { ObjectFields } from "./dsl/types.js";
export { modelDiagnostics } from "./model/diagnostic-codes.js";
export { ROOT_TYPES } from "./subgraph/projection.js";
export {
  type IndexScalar,
  type IndexPath,
  type IndexIdentity,
  type IndexId,
  type IndexMode,
  type IndexKind,
  type IndexAccess,
  type IndexOrder,
  type IndexField,
  type IndexKeyField,
  type IndexDependency,
  type IndexRestriction,
  type IndexHit,
  type IndexSourceDocument,
  type IndexProjection,
  type IndexContribution,
  type IndexParameter,
  type IndexHandle,
  type IndexHitOf,
  type IndexArgsOf,
  type IndexKeyOf,
  type IndexAccessArgs,
  indexId,
  sealIndexPlan,
  verifyIndexDigest,
  bindPackageIndex,
} from "./compiler/indexes/contract.js";
export {
  normalizeIndexScalar,
  compareIndexValues,
  compareIndexHits,
  encodeIndexKey,
} from "./compiler/indexes/values.js";
export {
  type IndexRange,
  type IndexRequest,
  type IndexOptions,
  type NormalizedIndexQuery,
  type IndexQueryLimits,
  type IndexLimits,
  effectiveIndexLimits,
  defaultIndexLimits,
  normalizeIndexParameters,
  captureIndexOptions,
  normalizeIndexQuery,
  matchesIndexQuery,
} from "./compiler/indexes/query.js";
export {
  type IndexErrorCode,
  type IndexRepair,
  type IndexError,
  isIndexErrorCode,
  isIndexError,
  IndexQueryError,
  indexFailure,
} from "./compiler/indexes/errors.js";
export * from "./compiler/indexes/selectors/index.js";
export {
  validateIndexRestrictions,
  permitsIndexDependency,
  validateIndexAccess,
} from "./compiler/indexes/restrictions.js";
export * from "./compiler/indexes/model/index.js";
export * from "./compiler/indexes/relations/index.js";
export {
  type IndexTransportRequest,
  type IndexTransportPage,
  indexTransportRequest,
  decodeIndexPage,
  validateIndexHit,
  type IndexTransportIssue,
  indexTransportIssue,
  indexTransportError,
  decodeIndexCatalog,
  decodeIndexExplanation,
} from "./compiler/indexes/transport.js";
export {
  canonicalJson as canonicalIndexJson,
  canonicalDigest as indexDigest,
} from "./kernel/primitives.js";
export * from "./compiler/indexes/history/index.js";
export {
  indexReadSignature,
  indexPublicationResult,
  type IndexReadSignature,
  indexSearchSchema,
  indexCutSchema,
} from "./compiler/indexes/signature.js";
