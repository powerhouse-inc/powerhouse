import type { Action } from "../../../../document-model/index.js";

export type Step = Pick<Action, "type" | "input"> & {
  /** Defaults to the scope the operation declares. */
  readonly scope?: string;
};

export type History = {
  readonly name: string;
  readonly steps: readonly Step[];
};

/** The 15 operations and the scope each one declares. */
export const OPERATION_SCOPES: Readonly<
  Partial<Record<string, "global" | "local">>
> = {
  ADD_FILE: "global",
  ADD_FOLDER: "global",
  DELETE_NODE: "global",
  UPDATE_FILE: "global",
  UPDATE_NODE: "global",
  COPY_NODE: "global",
  MOVE_NODE: "global",
  SET_DRIVE_NAME: "global",
  SET_DRIVE_ICON: "global",
  SET_SHARING_TYPE: "local",
  SET_AVAILABLE_OFFLINE: "local",
  ADD_LISTENER: "local",
  REMOVE_LISTENER: "local",
  ADD_TRIGGER: "local",
  REMOVE_TRIGGER: "local",
};

const listener = {
  listenerId: "l1",
  label: "Listener",
  block: false,
  system: true,
  filter: {
    documentType: ["*"],
    documentId: ["d1"],
    scope: ["global"],
    branch: ["main"],
  },
  callInfo: { transmitterType: "PullResponder", name: "pull", data: "" },
};

const trigger = {
  id: "t1",
  type: "PullResponder",
  data: { listenerId: "l1", url: "http://localhost", interval: "3000" },
};

/** One valid input per operation, in an order that lets each one succeed. */
export const VALID: readonly Step[] = [
  { type: "SET_DRIVE_NAME", input: { name: "Drive" } },
  { type: "SET_DRIVE_ICON", input: { icon: "icon.svg" } },
  { type: "ADD_FOLDER", input: { id: "f1", name: "Reports" } },
  { type: "ADD_FOLDER", input: { id: "f2", name: "2026", parentFolder: "f1" } },
  {
    type: "ADD_FILE",
    input: {
      id: "d1",
      name: "January",
      documentType: "test/doc",
      parentFolder: "f2",
    },
  },
  {
    type: "UPDATE_FILE",
    input: { id: "d1", name: "Jan", documentType: "test/other" },
  },
  { type: "UPDATE_NODE", input: { id: "f2", name: "Year" } },
  {
    type: "COPY_NODE",
    input: { srcId: "d1", targetId: "d2", targetParentFolder: "f2" },
  },
  { type: "MOVE_NODE", input: { srcFolder: "d2", targetParentFolder: "f1" } },
  { type: "DELETE_NODE", input: { id: "f2" } },
  { type: "SET_SHARING_TYPE", input: { type: "public" } },
  { type: "SET_AVAILABLE_OFFLINE", input: { availableOffline: true } },
  { type: "ADD_LISTENER", input: { listener } },
  { type: "ADD_TRIGGER", input: { trigger } },
  { type: "REMOVE_LISTENER", input: { listenerId: "l1" } },
  { type: "REMOVE_TRIGGER", input: { triggerId: "t1" } },
];

/** Inputs each operation refuses: a missing or mistyped field, and no object. */
const INVALID: readonly Step[] = [
  { type: "ADD_FILE", input: { id: "d1", name: "No type" } },
  { type: "ADD_FOLDER", input: { id: "f1", name: 5 } },
  { type: "DELETE_NODE", input: {} },
  { type: "UPDATE_FILE", input: { name: "No id" } },
  { type: "UPDATE_NODE", input: { id: null } },
  { type: "COPY_NODE", input: { srcId: "d1" } },
  { type: "MOVE_NODE", input: { targetParentFolder: "f1" } },
  { type: "SET_DRIVE_NAME", input: { name: null } },
  { type: "SET_DRIVE_ICON", input: { icon: 5 } },
  { type: "SET_SHARING_TYPE", input: { sharingType: "public" } },
  { type: "SET_AVAILABLE_OFFLINE", input: { availableOffline: "yes" } },
  { type: "ADD_LISTENER", input: { listener: { listenerId: "l1" } } },
  { type: "REMOVE_LISTENER", input: { listenerId: 1 } },
  { type: "ADD_TRIGGER", input: { trigger: { ...trigger, type: "Push" } } },
  { type: "REMOVE_TRIGGER", input: null },
];

/** Every input is valid, and the reducers refuse the change or adjust it. */
const REFUSED_OR_ADJUSTED: readonly Step[] = [
  { type: "ADD_FOLDER", input: { id: "f1", name: "Reports" } },
  { type: "ADD_FOLDER", input: { id: "f1", name: "Same id" } },
  { type: "ADD_FOLDER", input: { id: "f2", name: "Reports" } },
  { type: "ADD_FOLDER", input: { id: "f3", name: "" } },
  {
    type: "ADD_FOLDER",
    input: { id: "f4", name: "Child", parentFolder: "f1" },
  },
  {
    type: "ADD_FILE",
    input: { id: "d1", name: "tab\t", documentType: "test/doc" },
  },
  {
    type: "ADD_FILE",
    input: { id: "d1", name: "A", documentType: "test/doc" },
  },
  {
    type: "ADD_FILE",
    input: { id: "d1", name: "B", documentType: "test/doc" },
  },
  { type: "UPDATE_FILE", input: { id: "f1", name: "Not a file" } },
  { type: "UPDATE_FILE", input: { id: "missing", name: "Missing" } },
  { type: "UPDATE_NODE", input: { id: "missing", name: "Missing" } },
  { type: "UPDATE_NODE", input: { id: "f4", parentFolder: null } },
  // The folder is ignored: only MOVE_NODE moves a node.
  { type: "UPDATE_NODE", input: { id: "d1", parentFolder: "f1" } },
  { type: "MOVE_NODE", input: { srcFolder: "f1", targetParentFolder: "f1" } },
  { type: "MOVE_NODE", input: { srcFolder: "f4", targetParentFolder: "f1" } },
  { type: "MOVE_NODE", input: { srcFolder: "f1", targetParentFolder: "f4" } },
  { type: "COPY_NODE", input: { srcId: "missing", targetId: "x" } },
  { type: "COPY_NODE", input: { srcId: "d1", targetId: "d1" } },
  { type: "COPY_NODE", input: { srcId: "d1", targetId: "d2" } },
  { type: "DELETE_NODE", input: { id: "missing" } },
  { type: "ADD_LISTENER", input: { listener } },
  { type: "ADD_LISTENER", input: { listener } },
  { type: "REMOVE_LISTENER", input: { listenerId: "missing" } },
  { type: "ADD_TRIGGER", input: { trigger } },
  { type: "ADD_TRIGGER", input: { trigger } },
  { type: "REMOVE_TRIGGER", input: { triggerId: "missing" } },
];

/** Left-out optional fields and unknown keys, which reach the stored state. */
const OPTIONAL_AND_UNKNOWN: readonly Step[] = [
  { type: "SET_DRIVE_ICON", input: {} },
  { type: "SET_DRIVE_ICON", input: { icon: null } },
  {
    type: "ADD_FOLDER",
    input: { id: "f1", name: "Extra", parentFolder: null, color: "red" },
  },
  {
    type: "ADD_FILE",
    input: { id: "d1", name: "Extra", documentType: "test/doc", color: "red" },
  },
  {
    type: "ADD_LISTENER",
    input: {
      listener: {
        listenerId: "l1",
        block: false,
        system: false,
        // The state keeps `null`, which the served schema can't return.
        filter: { documentType: null },
        color: "red",
      },
    },
  },
  {
    type: "ADD_TRIGGER",
    input: {
      trigger: { ...trigger, data: { ...trigger.data, color: "red" } },
    },
  },
  { type: "ADD_TRIGGER", input: { trigger: { id: "t2", type: trigger.type } } },
];

const DELETED_WITH_ITS_CONTENTS: readonly Step[] = [
  { type: "ADD_FOLDER", input: { id: "f1", name: "Reports" } },
  { type: "ADD_FOLDER", input: { id: "f2", name: "2026", parentFolder: "f1" } },
  ...["d1", "d2", "d3"].map((id, index) => ({
    type: "ADD_FILE",
    input: {
      id,
      name: id,
      documentType: "test/doc",
      parentFolder: index === 1 ? "f2" : "f1",
    },
  })),
  { type: "DELETE_NODE", input: { id: "f1" } },
];

const UNDO_AND_REDO: readonly Step[] = [
  { type: "SET_DRIVE_NAME", input: { name: "One" } },
  { type: "ADD_FOLDER", input: { id: "f1", name: "Folder" } },
  { type: "SET_DRIVE_NAME", input: { name: "Two" } },
  { type: "UNDO", input: 1, scope: "global" },
  { type: "UNDO", input: 1, scope: "global" },
  { type: "REDO", input: 1, scope: "global" },
  { type: "SET_AVAILABLE_OFFLINE", input: { availableOffline: true } },
  { type: "UNDO", input: 1, scope: "local" },
  { type: "SET_DRIVE_NAME", input: { name: "Three" } },
];

export const HISTORIES: readonly History[] = [
  { name: "every operation", steps: VALID },
  { name: "invalid inputs", steps: INVALID },
  { name: "refused or adjusted changes", steps: REFUSED_OR_ADJUSTED },
  { name: "optional fields and unknown keys", steps: OPTIONAL_AND_UNKNOWN },
  { name: "a deleted folder", steps: DELETED_WITH_ITS_CONTENTS },
  { name: "undo and redo", steps: UNDO_AND_REDO },
];
