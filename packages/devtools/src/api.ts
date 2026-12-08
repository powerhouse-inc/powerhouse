export {
  DEVTOOLS_API_PATH,
  DEVTOOLS_PAGE_PATH,
  DEVTOOLS_TOKEN_META,
} from "./paths.js";

export const DEVTOOLS_TOKEN_HEADER = "x-ph-devtools-token";

export type {
  DevStackInfo,
  ProjectApp,
  ProjectAuthoring,
  ProjectCheck,
  ProjectCheckId,
  ProjectDiagnostic,
  ProjectDocumentModel,
  ProjectDocumentModelDetail,
  ProjectDocumentModelSummary,
  ProjectDocumentModelVersion,
  ProjectEditor,
  ProjectFile,
  ProjectFileList,
  ProjectFileText,
  ProjectLegacyLayout,
  ProjectManifestEntry,
  ProjectModuleFiles,
  ProjectModuleKind,
  ProjectOperation,
  ProjectPackageManifest,
  ProjectProcessor,
  ProjectSection,
  ProjectSnapshot,
  ProjectStateScope,
  ProjectSubgraph,
  ProjectReader,
} from "./project-types.js";
export type {
  SubgraphAuthoring,
  SubgraphLegacyKind,
} from "./subgraph-authoring.js";

export type DevtoolsApiErrorCode =
  | "bad_host"
  | "bad_origin"
  | "bad_token"
  | "bad_method"
  | "not_found"
  | "internal";

export type DevtoolsApiError = {
  error: { code: DevtoolsApiErrorCode; message: string };
};
