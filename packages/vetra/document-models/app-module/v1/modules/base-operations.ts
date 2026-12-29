import {
  AddDocumentTypeInput,
  appModuleModel,
  RemoveDocumentTypeInput,
  SetAppNameInput,
  SetAppStatusInput,
  SetDocumentTypesInput,
} from "../definition.js";

export const appModuleBaseOperations = appModuleModel.module(
  "base_operations",
  {
    description:
      "Set the app's identity, lifecycle status, and the document types it handles.",
    operations: (scopes) => ({
      setAppName: scopes.global({
        description:
          "Set the display name of the drive app. Also determines the generated folder name under `editors/`.",
        input: SetAppNameInput,
        reduce(state, input) {
          const trimmedName = input.name.trim();
          if (trimmedName === "") {
            throw new Error("App name cannot be empty");
          }
          state.name = trimmedName;
        },
      }),
      setAppStatus: scopes.global({
        description:
          "Move the app between DRAFT and CONFIRMED. Codegen only runs once the status is CONFIRMED.",
        input: SetAppStatusInput,
        reduce(state, input) {
          state.status = input.status;
        },
      }),
      addDocumentType: scopes.global({
        description:
          "Append a document type id to the list of types this app handles. The first type added narrows the app from every type to the listed ones.",
        input: AddDocumentTypeInput,
        reduce(state, input) {
          const existingAllowedDocumentTypes = state.allowedDocumentTypes ?? [];
          const newDocumentType = input.documentType;
          const newAllowedDocumentTypesSet = new Set(
            existingAllowedDocumentTypes,
          ).add(newDocumentType);
          const newAllowedDocumentTypes = [...newAllowedDocumentTypesSet];
          state.allowedDocumentTypes = newAllowedDocumentTypes;
        },
      }),
      removeDocumentType: scopes.global({
        description:
          "Remove a document type id from the handled list. No-op if the type is not present. Removing the last type leaves an empty list, which accepts every type.",
        input: RemoveDocumentTypeInput,
        reduce(state, input) {
          const existingAllowedDocumentTypes = state.allowedDocumentTypes;
          const documentTypeToRemove = input.documentType;
          const newAllowedDocumentTypes = existingAllowedDocumentTypes?.filter(
            (dt) => dt !== documentTypeToRemove,
          );
          state.allowedDocumentTypes = newAllowedDocumentTypes ?? [];
        },
      }),
      setDocumentTypes: scopes.global({
        description:
          "Replace the entire allowed-document-types list in one call. An empty list accepts every document type.",
        input: SetDocumentTypesInput,
        reduce(state, input) {
          state.allowedDocumentTypes = input.documentTypes;
        },
      }),
    }),
  },
);
