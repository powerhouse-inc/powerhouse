import type {
  DocumentModelGlobalState,
  Reducer,
} from "../document-model/types.js";
import { DocumentDrive } from "./definition.js";
import type {
  DocumentDrivePHState,
  DriveDocumentModelModule,
} from "./types.js";
import {
  assertIsDocumentOfType,
  assertIsStateOfType,
  isDocumentOfType,
  isStateOfType,
} from "./utils.js";

export const driveDocumentModel: DocumentModelGlobalState =
  DocumentDrive.documentModel.global;

export const driveDocumentReducer: Reducer<DocumentDrivePHState> =
  DocumentDrive.reducer;

export const driveDocumentModelModule: DriveDocumentModelModule = {
  ...DocumentDrive,
  utils: {
    ...DocumentDrive.utils,
    isStateOfType,
    assertIsStateOfType,
    isDocumentOfType,
    assertIsDocumentOfType,
  },
};
