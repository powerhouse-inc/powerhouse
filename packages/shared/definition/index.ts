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
  SUBGRAPH_PROTOCOL,
} from "./subgraph/index.js";
export type {
  SubgraphArgsOf,
  SubgraphBinding,
  SubgraphCompilation,
  SubgraphDescription,
  SubgraphEntry,
  SubgraphEntryBuilders,
  SubgraphProtocol,
  SubgraphProtocolRead,
  SubgraphResolverCall,
  SubgraphResolveTypeCall,
} from "./subgraph/index.js";
