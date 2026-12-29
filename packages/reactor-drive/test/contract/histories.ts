import type { Action } from "@powerhousedao/shared/document-model";

export type Step = Pick<Action, "type" | "input" | "scope">;

export type History = {
  readonly name: string;
  readonly steps: readonly Step[];
};

/** Valid inputs of the four operations that change the drive's state. */
const VALID_STATE: readonly Step[] = [
  { type: "SET_DRIVE_NAME", scope: "global", input: { name: "Drive" } },
  { type: "SET_DRIVE_ICON", scope: "global", input: { icon: "icon.svg" } },
  { type: "SET_DRIVE_ICON", scope: "global", input: { icon: null } },
  // Stores `undefined`, not `null`.
  { type: "SET_DRIVE_ICON", scope: "global", input: {} },
  {
    type: "SET_SHARING_TYPE",
    scope: "local",
    input: { sharingType: "PUBLIC" },
  },
  {
    type: "SET_AVAILABLE_OFFLINE",
    scope: "local",
    input: { availableOffline: true, color: "red" },
  },
  {
    type: "SET_AVAILABLE_OFFLINE",
    scope: "local",
    input: { availableOffline: false },
  },
];

const VALID_FOLDERS: readonly Step[] = [
  {
    type: "ADD_FOLDER",
    scope: "document",
    input: { folderId: "f1", parentFolderId: null, name: "Reports" },
  },
  {
    type: "UPDATE_FOLDER",
    scope: "document",
    input: { folderId: "f1", name: "Archive" },
  },
  { type: "REMOVE_FOLDER", scope: "document", input: { folderId: "f1" } },
];

/** The folder shape a document-drive uses. Drives already hold it. */
const OLD_SHAPE_FOLDER: Step = {
  type: "ADD_FOLDER",
  scope: "document",
  input: { id: "f2", name: "Old shape", parentFolder: null },
};

const INVALID_FOLDERS: readonly Step[] = [
  { type: "ADD_FOLDER", scope: "document", input: { folderId: "f1" } },
  { type: "UPDATE_FOLDER", scope: "document", input: { name: "No id" } },
  { type: "REMOVE_FOLDER", scope: "document", input: {} },
  { type: "REMOVE_FOLDER", scope: "document", input: null },
];

/** Histories that every version of the model must keep unchanged. */
export const HISTORIES: readonly History[] = [
  { name: "state operations", steps: VALID_STATE },
  {
    name: "folder operations",
    steps: [...VALID_FOLDERS, OLD_SHAPE_FOLDER],
  },
  { name: "folder operations with invalid inputs", steps: INVALID_FOLDERS },
  {
    name: "folder operations sent as global",
    steps: [...VALID_FOLDERS, OLD_SHAPE_FOLDER].map((step) => ({
      ...step,
      scope: "global",
    })),
  },
  {
    name: "undo and redo",
    steps: [
      { type: "SET_DRIVE_NAME", scope: "global", input: { name: "One" } },
      { type: "SET_DRIVE_NAME", scope: "global", input: { name: "Two" } },
      { type: "UNDO", scope: "global", input: 1 },
      { type: "REDO", scope: "global", input: 1 },
      { type: "UNDO", scope: "global", input: 1 },
      { type: "SET_DRIVE_ICON", scope: "global", input: { icon: "i" } },
    ],
  },
];
