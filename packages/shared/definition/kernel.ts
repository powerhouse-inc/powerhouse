// Diagnostics and canonical primitives for document-model's tooling. Not part
// of the authoring API: names here change without notice.
export {
  rejectionReceived,
  snapshotArray,
  snapshotDataRecord,
  snapshotRecord,
} from "./kernel/data-properties.js";
export { DefinitionDiagnosticCollector } from "./kernel/diagnostic-collector.js";
export {
  compareDefinitionDiagnostics,
  compareDefinitionPaths,
  defineDiagnosticCatalog,
  describeReceived,
  type DiagnosticCatalog,
  formatDefinitionDiagnostic,
  formatDefinitionSource,
  sortDefinitionDiagnostics,
} from "./kernel/diagnostics.js";
export { definitionEquals, foldTypeExtensions } from "./kernel/graphql-ast.js";
export {
  EMPTY_INPUT_FIELD_NAME,
  canonicalDigest,
  canonicalJson,
  compareCodeUnits,
  isNFC,
} from "./kernel/primitives.js";
