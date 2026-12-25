import type { Action } from "@powerhousedao/shared/document-model";
import { ReactorDrive } from "./definition.js";
import type {
  AddFolderActionInput,
  RemoveFolderActionInput,
  UpdateFolderActionInput,
} from "./types.js";

export type SetDriveNameInput = { name: string };
export type SetDriveIconInput = { icon: string | null };
export type SetSharingTypeInput = { sharingType: string };
export type SetAvailableOfflineInput = { availableOffline: boolean };

export const reactorDriveActions: {
  setDriveName: (input: SetDriveNameInput) => Action;
  setDriveIcon: (input: SetDriveIconInput) => Action;
  setSharingType: (input: SetSharingTypeInput) => Action;
  setAvailableOffline: (input: SetAvailableOfflineInput) => Action;
  addFolder: (input: AddFolderActionInput) => Action;
  updateFolder: (input: UpdateFolderActionInput) => Action;
  removeFolder: (input: RemoveFolderActionInput) => Action;
} = ReactorDrive.actions;

export const {
  setDriveName: setDriveNameAction,
  setDriveIcon: setDriveIconAction,
  setSharingType: setSharingTypeAction,
  setAvailableOffline: setAvailableOfflineAction,
  addFolder: addFolderAction,
  updateFolder: updateFolderAction,
  removeFolder: removeFolderAction,
} = reactorDriveActions;
