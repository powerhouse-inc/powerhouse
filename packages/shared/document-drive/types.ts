import type {
  DocumentModelModule,
  PHBaseState,
  PHDocument,
} from "document-model";
import type {
  DocumentDriveGlobalState,
  DocumentDriveLocalState,
} from "./schema/types.js";

export * from "./action-types.js";
export * from "./schema/types.js";
export * from "./src/types.js";

export type DocumentDrivePHState = PHBaseState & {
  global: DocumentDriveGlobalState;
  local: DocumentDriveLocalState;
};

export type DocumentDriveDocument = PHDocument<DocumentDrivePHState>;

export type DriveDocumentModelModule =
  DocumentModelModule<DocumentDrivePHState>;
