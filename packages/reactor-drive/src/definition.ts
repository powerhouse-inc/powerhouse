import { defineDocumentModel, materialize, ph } from "document-model";
import {
  REACTOR_DRIVE_DOCUMENT_TYPE,
  REACTOR_DRIVE_FILE_EXTENSION,
} from "./constants.js";

const context = defineDocumentModel({
  id: REACTOR_DRIVE_DOCUMENT_TYPE,
  name: "ReactorDrive",
  description: "",
  extension: REACTOR_DRIVE_FILE_EXTENSION,
  version: 1,
  author: { name: "Powerhouse Inc", website: "https://www.powerhouse.inc/" },
  scopes: {
    global: {
      schema: ph.object("ReactorDriveState", {
        fields: { name: ph.String({ required: true }), icon: ph.String() },
      }),
      initialValue: { name: "", icon: null },
    },
    local: {
      schema: ph.object("ReactorDriveLocalState", {
        fields: {
          sharingType: ph.String({ required: true }),
          availableOffline: ph.Boolean({ required: true }),
        },
      }),
      initialValue: { sharingType: "private", availableOffline: false },
    },
  },
});

const baseOperations = context.module("base_operations", {
  description: "",
  operations: ({ global, local, document }) => ({
    setDriveName: global({
      input: { name: ph.String({ required: true }) },
      reduce(state, input) {
        state.name = input.name;
      },
    }),
    setDriveIcon: global({
      input: { icon: ph.String() },
      reduce(state, input) {
        // `SET_DRIVE_ICON {}` has always stored `undefined`, not `null`.
        state.icon = input.icon as string | null;
      },
    }),
    setSharingType: local({
      input: { sharingType: ph.String({ required: true }) },
      reduce(state, input) {
        state.sharingType = input.sharingType;
      },
    }),
    setAvailableOffline: local({
      input: { availableOffline: ph.Boolean({ required: true }) },
      reduce(state, input) {
        state.availableOffline = input.availableOffline;
      },
    }),
    // Recorded for sync; `NodeProcessor` turns them into nodes.
    addFolder: document({
      input: {
        folderId: ph.String({ required: true }),
        parentFolderId: ph.String(),
        name: ph.String({ required: true }),
      },
    }),
    updateFolder: document({
      input: {
        folderId: ph.String({ required: true }),
        name: ph.String(),
        parentFolderId: ph.String(),
      },
    }),
    removeFolder: document({
      input: { folderId: ph.String({ required: true }) },
    }),
  }),
});

export const ReactorDrive = materialize(
  context.version({ modules: [baseOperations] }),
);
