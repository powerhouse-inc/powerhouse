import type {
  DocumentDriveGlobalState,
  DocumentDriveLocalState,
} from "./schema/types.js";
import type { DocumentDrivePHState } from "./types.js";
import type {
  AssertIsDocumentOfType,
  AssertIsStateOfType,
  CreateDocument,
  CreateState,
  IsDocumentOfType,
  IsStateOfType,
  LoadFromInput,
  SaveToFileHandle,
} from "document-model";
import { DocumentDrive } from "./definition.js";
import {
  assertIsDriveDocument,
  assertIsDriveState,
  isDriveDocument,
  isDriveState,
} from "./guards.js";

export const initialGlobalState: DocumentDriveGlobalState = {
  name: "",
  nodes: [],
  icon: null,
};
export const initialLocalState: DocumentDriveLocalState = {
  listeners: [],
  triggers: [],
  sharingType: "private",
  availableOffline: false,
};

export const driveCreateState: CreateState<DocumentDrivePHState> =
  DocumentDrive.utils.createState;
export const driveCreateDocument: CreateDocument<DocumentDrivePHState> =
  DocumentDrive.utils.createDocument;
export const driveSaveToFileHandle: SaveToFileHandle =
  DocumentDrive.utils.saveToFileHandle;
export const driveLoadFromInput: LoadFromInput<DocumentDrivePHState> =
  DocumentDrive.utils.loadFromInput;
// The drive keeps its own guards: the definition's don't check `local`, and
// accept a missing nullable field.
export const isStateOfType: IsStateOfType<DocumentDrivePHState> = isDriveState;
export const assertIsStateOfType: AssertIsStateOfType<DocumentDrivePHState> =
  assertIsDriveState;
export const isDocumentOfType: IsDocumentOfType<DocumentDrivePHState> =
  isDriveDocument;
export const assertIsDocumentOfType: AssertIsDocumentOfType<DocumentDrivePHState> =
  assertIsDriveDocument;
