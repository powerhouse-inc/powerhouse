// Compiler, DSL and subgraph pieces for document-model's tooling. Not part of
// the authoring API: names here change without notice.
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
