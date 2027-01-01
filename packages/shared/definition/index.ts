/**
 * @experimental Hosts project the GraphQL a specification serves without
 * re-parsing its stored SDL.
 */
export { projectDocumentModelGraphQL } from "./compiler/graphql-projection.js";
/** @experimental The GraphQL documents a host serves for a specification. */
export type { DocumentModelGraphQLProjection } from "./compiler/graphql-projection.js";
export { ph } from "./dsl/field.js";
export type {
  ErrorCodeOf,
  ErrorListing,
  OperationError,
  OperationErrorClass,
  OperationErrorExtensions,
  OperationErrorReport,
} from "./dsl/operation-error.js";
export { hostScalarFactories as hostScalars } from "./dsl/scalar-fields.js";
export { DefinitionError } from "./kernel/diagnostics.js";
export type { Ph } from "./dsl/field.js";
export type {
  AnyFieldDescriptor,
  AnyTypeDescriptor,
  EnumDescriptor,
  InputDescriptor,
  InputObjectOf,
  InputOf,
  InterfaceDescriptor,
  ListDescriptor,
  ObjectDescriptor,
  OutputObjectOf,
  ReferenceDescriptor,
  ScalarDescriptor,
  SourceOf,
  UnionDescriptor,
} from "./dsl/types.js";
export { defineDocumentModel } from "./model/define-document-model.js";
export { defineDocumentModelFamily } from "./model/family.js";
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
  appendIndexPackages,
  IndexSelectorHistory,
  assertSameIndexExports,
  readIndexPackage,
  type ModelIndexPackage,
} from "./compiler/indexes/package.js";
export type {
  ActionsForOperationTokens,
  DocumentModelConfig,
  DocumentModelContext,
  DocumentModelFamilyDefinition,
  DocumentModelVersionDefinition,
  ModelModuleToken,
  ModelOperationToken,
  ModelState,
  RecordingModelContext,
} from "./model/types.js";
/**
 * @experimental Hosts and readers choose the native or the stored path from
 * the inspection kind.
 */
export {
  inspectDocumentModelDefinition,
  operationsByActionType,
  type StructuredOperation,
} from "./runtime/inspection.js";
/** @experimental Whether a module's structured definition can be served. */
export type {
  DocumentModelDefinitionInspection,
  InspectableDocumentModelModule,
} from "./runtime/inspection.js";
export { isLegacyDocumentModelModule } from "./runtime/inspection.js";
export { materialize } from "./runtime/materialize.js";
export type {
  ActionOf,
  DocumentModelFamily,
  DocumentOf,
  GlobalStateOf,
  LocalStateOf,
  MaterializedDocumentModelModule,
} from "./runtime/types.js";
export {
  compileSubgraph,
  createSubgraphEntryBuilders,
  projectSubgraphGraphQL,
  readSubgraphProtocol,
  verifySubgraphPublication,
  SUBGRAPH_PROTOCOL,
} from "./subgraph/index.js";
export type {
  SubgraphArgsOf,
  SubgraphBinding,
  SubgraphCompilation,
  SubgraphDescription,
  SubgraphEntry,
  SubgraphEntryBuilders,
  SubgraphIndexBinding,
  SubgraphProtocol,
  SubgraphProtocolRead,
  SubgraphResolverCall,
  SubgraphResolveTypeCall,
} from "./subgraph/index.js";
export {
  normalizeIndexScalar,
  compareIndexHits,
  indexHitPosition,
  indexHitRetentionBytes,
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
  permitsIndexDependency,
  validateIndexRestrictions,
  validateIndexAccess,
} from "./compiler/indexes/restrictions.js";
export type {
  ModelCaseBuilder,
  ModelCaseWhenBuilder,
  ModelCaseThenBuilder,
  ModelCaseEndBuilder,
  ModelCaseExpression,
  ModelCaseFactory,
  ModelCoalesce,
  ModelExpression,
  ModelExpressionBuilder,
  ModelFunctions,
  ModelIndexBuilder,
  ModelIndexCompute,
  ModelIndexEach,
  ModelIndexPairs,
  ModelIndexPath,
  ModelIndexMatch,
  ModelFieldReference,
  ModelListReference,
  ModelEnumDomain,
  ModelColumnContext,
  ModelIndexContext,
  ModelIndexContextOf,
  ModelIndexSteps,
  DirectModelIndexSteps,
  ModelIndexToken,
  ModelIndexHandles,
  ModelIndexMap,
  ModelIndexPlan,
  ModelIndexSelector,
  ModelIndexOptions,
  ModelModuleSource,
} from "./compiler/indexes/model/index.js";
export {
  markModelIndexSelector,
  ModelIndexError,
  projectModelIndex,
  bindModelIndexProgram,
  validateModelIndex,
} from "./compiler/indexes/model/index.js";
export {
  type IndexCandidateKey,
  type IndexCandidateObservation,
  type IndexCandidateLink,
  type PackagePlan,
  type PackageIndexSource,
  type PackageIndexQuery,
  type PackageIndexRelation,
  type PackageIndexMeasure,
  type PackageIndexGrain,
  type PackageIndexPlan,
  type PackageIndexSearch,
  type PackageIndexSearchArgs,
  bindPackageIndexPrograms,
  defineIndex,
  evaluatePackageIndex,
  from,
  hasIndexCandidates,
  indexCandidateObservations,
  indexCandidateTargets,
  IndexCandidateProjection,
  projectIndexSource,
  validatePackageIndex,
} from "./compiler/indexes/relations/index.js";
export {
  type IndexTransportRequest,
  type IndexTransportPage,
  indexTransportRequest,
  decodeIndexPage,
  validateIndexHit,
  decodeIndexRanking,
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
export type * from "./compiler/indexes/history/contract.js";
export {
  externalFacts,
  historyBucketBounds,
  historySourceFields,
  isHistoryBinding,
  normalizeHistoryCut,
  operations,
} from "./compiler/indexes/history/index.js";

export type { ModelIndexLimits } from "./compiler/indexes/model/limits.js";
export {
  indexReadSignature,
  type IndexReadSignature,
} from "./compiler/indexes/signature.js";
