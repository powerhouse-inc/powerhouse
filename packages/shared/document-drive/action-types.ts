import type { Action } from "../document-model/actions.js";
import type { SignalDispatch } from "../document-model/types.js";
import type {
  AddFileInput,
  AddFolderInput,
  AddListenerInput,
  AddTriggerInput,
  CopyNodeInput,
  DeleteNodeInput,
  DocumentDriveGlobalState,
  DocumentDriveLocalState,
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

export type AddFileAction = Action & { type: "ADD_FILE"; input: AddFileInput };
export type AddFolderAction = Action & {
  type: "ADD_FOLDER";
  input: AddFolderInput;
};
export type DeleteNodeAction = Action & {
  type: "DELETE_NODE";
  input: DeleteNodeInput;
};
export type UpdateFileAction = Action & {
  type: "UPDATE_FILE";
  input: UpdateFileInput;
};
export type UpdateNodeAction = Action & {
  type: "UPDATE_NODE";
  input: UpdateNodeInput;
};
export type CopyNodeAction = Action & {
  type: "COPY_NODE";
  input: CopyNodeInput;
};
export type MoveNodeAction = Action & {
  type: "MOVE_NODE";
  input: MoveNodeInput;
};

export type DocumentDriveNodeAction =
  | AddFileAction
  | AddFolderAction
  | DeleteNodeAction
  | UpdateFileAction
  | UpdateNodeAction
  | CopyNodeAction
  | MoveNodeAction;

export interface DocumentDriveNodeOperations {
  addFileOperation: (
    state: DocumentDriveGlobalState,
    action: AddFileAction,
    dispatch?: SignalDispatch,
  ) => void;
  addFolderOperation: (
    state: DocumentDriveGlobalState,
    action: AddFolderAction,
    dispatch?: SignalDispatch,
  ) => void;
  deleteNodeOperation: (
    state: DocumentDriveGlobalState,
    action: DeleteNodeAction,
    dispatch?: SignalDispatch,
  ) => void;
  updateFileOperation: (
    state: DocumentDriveGlobalState,
    action: UpdateFileAction,
    dispatch?: SignalDispatch,
  ) => void;
  updateNodeOperation: (
    state: DocumentDriveGlobalState,
    action: UpdateNodeAction,
    dispatch?: SignalDispatch,
  ) => void;
  copyNodeOperation: (
    state: DocumentDriveGlobalState,
    action: CopyNodeAction,
    dispatch?: SignalDispatch,
  ) => void;
  moveNodeOperation: (
    state: DocumentDriveGlobalState,
    action: MoveNodeAction,
    dispatch?: SignalDispatch,
  ) => void;
}

export type SetDriveNameAction = Action & {
  type: "SET_DRIVE_NAME";
  input: SetDriveNameInput;
};
export type SetDriveIconAction = Action & {
  type: "SET_DRIVE_ICON";
  input: SetDriveIconInput;
};
export type SetSharingTypeAction = Action & {
  type: "SET_SHARING_TYPE";
  input: SetSharingTypeInput;
};
export type SetAvailableOfflineAction = Action & {
  type: "SET_AVAILABLE_OFFLINE";
  input: SetAvailableOfflineInput;
};
export type AddListenerAction = Action & {
  type: "ADD_LISTENER";
  input: AddListenerInput;
};
export type RemoveListenerAction = Action & {
  type: "REMOVE_LISTENER";
  input: RemoveListenerInput;
};
export type AddTriggerAction = Action & {
  type: "ADD_TRIGGER";
  input: AddTriggerInput;
};
export type RemoveTriggerAction = Action & {
  type: "REMOVE_TRIGGER";
  input: RemoveTriggerInput;
};

export type DocumentDriveDriveAction =
  | SetDriveNameAction
  | SetDriveIconAction
  | SetSharingTypeAction
  | SetAvailableOfflineAction
  | AddListenerAction
  | RemoveListenerAction
  | AddTriggerAction
  | RemoveTriggerAction;

export interface DocumentDriveDriveOperations {
  setDriveNameOperation: (
    state: DocumentDriveGlobalState,
    action: SetDriveNameAction,
    dispatch?: SignalDispatch,
  ) => void;
  setDriveIconOperation: (
    state: DocumentDriveGlobalState,
    action: SetDriveIconAction,
    dispatch?: SignalDispatch,
  ) => void;
  setSharingTypeOperation: (
    state: DocumentDriveLocalState,
    action: SetSharingTypeAction,
    dispatch?: SignalDispatch,
  ) => void;
  setAvailableOfflineOperation: (
    state: DocumentDriveLocalState,
    action: SetAvailableOfflineAction,
    dispatch?: SignalDispatch,
  ) => void;
  addListenerOperation: (
    state: DocumentDriveLocalState,
    action: AddListenerAction,
    dispatch?: SignalDispatch,
  ) => void;
  removeListenerOperation: (
    state: DocumentDriveLocalState,
    action: RemoveListenerAction,
    dispatch?: SignalDispatch,
  ) => void;
  addTriggerOperation: (
    state: DocumentDriveLocalState,
    action: AddTriggerAction,
    dispatch?: SignalDispatch,
  ) => void;
  removeTriggerOperation: (
    state: DocumentDriveLocalState,
    action: RemoveTriggerAction,
    dispatch?: SignalDispatch,
  ) => void;
}

export type DocumentDriveAction =
  | DocumentDriveNodeAction
  | DocumentDriveDriveAction;
