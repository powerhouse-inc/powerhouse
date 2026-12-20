/**
 * Version 1 of the App Module document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const StatusType = ph.enum("StatusType", {
  description:
    "Lifecycle status of a module definition.\n- DRAFT: still being edited; codegen does not run.\n- CONFIRMED: locked in; codegen produces the corresponding scaffold.",
  values: ["DRAFT", "CONFIRMED"],
});

export const AppModuleState = ph.object("AppModuleState", {
  description:
    "Configuration for a Drive App contributed by the package. Drive apps render a\ncustom view at the drive level (instead of, or alongside, the document file\ntree) and can opt into which document types they accept.",
  fields: {
    name: ph.String({
      required: true,
      description:
        "Display name of the drive app. Also used as the source for the generated folder name under `editors/`.",
    }),
    status: ph.ref(StatusType, {
      required: true,
      description:
        "Lifecycle status. While DRAFT the app definition is editable and codegen is skipped; switching to CONFIRMED triggers app scaffold generation.",
    }),
    allowedDocumentTypes: ph.list(ph.String({ required: true }), {
      description:
        "Document type ids this app handles. `null` and an empty list both mean the app accepts every document type.",
    }),
    isDragAndDropEnabled: ph.Boolean({
      required: true,
      description:
        "Whether the app surface accepts dropped files from the user. Defaults to true.",
    }),
  },
});

export const SetAppNameInput = ph.input("SetAppNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const SetAppStatusInput = ph.input("SetAppStatusInput", {
  fields: { status: ph.ref(StatusType, { required: true }) },
});

export const AddDocumentTypeInput = ph.input("AddDocumentTypeInput", {
  fields: { documentType: ph.String({ required: true }) },
});

export const RemoveDocumentTypeInput = ph.input("RemoveDocumentTypeInput", {
  fields: { documentType: ph.String({ required: true }) },
});

export const SetDocumentTypesInput = ph.input("SetDocumentTypesInput", {
  fields: {
    documentTypes: ph.list(ph.String({ required: true }), { required: true }),
  },
});

export const SetDragAndDropEnabledInput = ph.input(
  "SetDragAndDropEnabledInput",
  { fields: { enabled: ph.Boolean({ required: true }) } },
);

export const appModuleModel = defineDocumentModel({
  id: "powerhouse/app",
  name: "App Module",
  description:
    "Declares a custom Drive App (a drive-level UI surface) shipped by a Vetra Reactor Package. Use one App Module document per drive app: configure which document types it handles, whether it accepts drag-and-drop, and mark it CONFIRMED to trigger codegen of the corresponding app scaffold under `editors/<app-id>/`.",
  extension: ".app",
  version: 1,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: AppModuleState,
      initialValue: {
        name: "",
        status: "DRAFT",
        allowedDocumentTypes: null,
        isDragAndDropEnabled: true,
      },
    },
  },
});
