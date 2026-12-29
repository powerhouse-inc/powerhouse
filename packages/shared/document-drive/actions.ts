import type {
  AddFileAction,
  AddFolderAction,
  AddListenerAction,
  AddTriggerAction,
  CopyNodeAction,
  DeleteNodeAction,
  MoveNodeAction,
  RemoveListenerAction,
  RemoveTriggerAction,
  SetAvailableOfflineAction,
  SetDriveIconAction,
  SetDriveNameAction,
  SetSharingTypeAction,
  UpdateFileAction,
  UpdateNodeAction,
} from "./action-types.js";
import { DocumentDrive } from "./definition.js";
import type {
  AddFileInput,
  AddFolderInput,
  AddListenerInput,
  AddTriggerInput,
  CopyNodeInput,
  DeleteNodeInput,
  MoveNodeInput,
  RemoveListenerInput,
  RemoveTriggerInput,
  SetAvailableOfflineInput,
  SetDriveIconInput,
  SetDriveNameInput,
  SetSharingTypeInput,
  UpdateFileInput,
  UpdateNodeInput,
} from "./schema/types.js";

const { actions } = DocumentDrive;

export const addFile: (input: AddFileInput) => AddFileAction = actions.addFile;
export const addFolder: (input: AddFolderInput) => AddFolderAction =
  actions.addFolder;
export const deleteNode: (input: DeleteNodeInput) => DeleteNodeAction =
  actions.deleteNode;
export const updateFile: (input: UpdateFileInput) => UpdateFileAction =
  actions.updateFile;
export const updateNode: (input: UpdateNodeInput) => UpdateNodeAction =
  actions.updateNode;
export const copyNode: (input: CopyNodeInput) => CopyNodeAction =
  actions.copyNode;
export const moveNode: (input: MoveNodeInput) => MoveNodeAction =
  actions.moveNode;
export const setDriveName: (input: SetDriveNameInput) => SetDriveNameAction =
  actions.setDriveName;
export const setDriveIcon: (input: SetDriveIconInput) => SetDriveIconAction =
  actions.setDriveIcon;
export const setSharingType: (
  input: SetSharingTypeInput,
) => SetSharingTypeAction = actions.setSharingType;
export const setAvailableOffline: (
  input: SetAvailableOfflineInput,
) => SetAvailableOfflineAction = actions.setAvailableOffline;
// The published input type has mutable lists; the model's are readonly.
export const addListener = actions.addListener as (
  input: AddListenerInput,
) => AddListenerAction;
export const removeListener: (
  input: RemoveListenerInput,
) => RemoveListenerAction = actions.removeListener;
export const addTrigger: (input: AddTriggerInput) => AddTriggerAction =
  actions.addTrigger;
export const removeTrigger: (input: RemoveTriggerInput) => RemoveTriggerAction =
  actions.removeTrigger;
