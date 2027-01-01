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
} from "./authoring.js";
export type {
  ModelIndexPlan,
  ModelIndexSelector,
  ModelIndexOptions,
  ModelModuleSource,
} from "./plan.js";
export { ModelIndexError } from "./error.js";
export { markModelIndexSelector } from "./compile.js";
export { indexFieldForDescriptor } from "./fields.js";
export { compileModelColumns } from "./references.js";
export { evaluateModelColumn, projectModelIndex } from "./project.js";
export {
  bindModelIndexProgram,
  validateModelColumn,
  validateModelIndex,
  modelIndexOverlaps,
} from "./validate.js";
