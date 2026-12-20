import {
  AddDocumentTypeInput,
  documentEditorModel,
  RemoveDocumentTypeInput,
  SetEditorNameInput,
  SetEditorStatusInput,
} from "../definition.js";

export const documentEditorBaseOperations = documentEditorModel.module(
  "base_operations",
  {
    description:
      "Set the editor's identity, lifecycle status, and the document types it handles.",
    operations: (scopes) => ({
      setEditorName: scopes.global({
        description:
          "Set the display name of the editor. Also determines the generated folder name under `editors/`.",
        input: SetEditorNameInput,
        reduce(state, input) {
          const trimmedName = input.name.trim();
          if (trimmedName === "") {
            throw new Error("Editor name cannot be empty");
          }
          state.name = trimmedName;
        },
      }),
      addDocumentType: scopes.global({
        description:
          "Register a document type this editor can edit. Caller supplies a stable id so the entry can be removed later.",
        input: AddDocumentTypeInput,
        reduce(state, input) {
          // Check for duplicate ID
          const existingId = state.documentTypes.find(
            (dt) => dt.id === input.id,
          );
          if (existingId) {
            throw new Error(
              `Document type with id "${input.id}" already exists`,
            );
          }

          state.documentTypes.push({
            id: input.id,
            documentType: input.documentType,
          });
        },
      }),
      removeDocumentType: scopes.global({
        description: "Remove a registered document type entry by its id.",
        input: RemoveDocumentTypeInput,
        reduce(state, input) {
          state.documentTypes = state.documentTypes.filter(
            (documentType) => documentType.id !== input.id,
          );
        },
      }),
      setEditorStatus: scopes.global({
        description:
          "Move the editor between DRAFT and CONFIRMED. Codegen only runs once the status is CONFIRMED — leaving it DRAFT means no editor files are produced.",
        input: SetEditorStatusInput,
        reduce(state, input) {
          state.status = input.status;
        },
      }),
    }),
  },
);
