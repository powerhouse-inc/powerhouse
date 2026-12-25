import type {
  CreateDocument,
  CreateState,
  Reducer,
} from "@powerhousedao/shared/document-model";
import { ReactorDrive } from "./definition.js";
import type {
  ReactorDriveDocumentModelModule,
  ReactorDrivePHState,
} from "./types.js";

export const reactorDriveCreateState: CreateState<ReactorDrivePHState> =
  ReactorDrive.utils.createState;

export const reactorDriveCreateDocument: CreateDocument<ReactorDrivePHState> =
  ReactorDrive.utils.createDocument;

export const reactorDriveDocumentReducer: Reducer<ReactorDrivePHState> =
  ReactorDrive.reducer;

export const reactorDriveDocumentModelModule: ReactorDriveDocumentModelModule =
  ReactorDrive;
