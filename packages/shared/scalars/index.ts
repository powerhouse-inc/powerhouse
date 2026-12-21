export {
  scalarCatalog,
  documentModelScalars,
  getCatalogScalar,
} from "./catalog.js";
export {
  type CustomScalar,
  defineScalar,
} from "../definition/dsl/define-scalar.js";
/**
 * @experimental A host that holds a package's `defineScalar` binding compares
 * it with the metadata a definition stores for that scalar.
 */
export { storedScalarDefinition } from "./stored-definition.js";
export { modelPackageScalars } from "./model-scalars.js";
export {
  isScalarDefinition,
  scalarDefinitionVersion,
  SCALAR_DEFINITION_VERSION,
} from "./types.js";
export type {
  DescribedScalarDefinition,
  ScalarCoercion,
  ScalarDefinition,
  ScalarRepresentation,
  ScalarValue,
} from "./types.js";
export type { ScalarLiteralNode } from "./scalar-literal.js";
