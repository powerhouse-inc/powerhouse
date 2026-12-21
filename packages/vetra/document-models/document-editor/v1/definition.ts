/**
 * Version 1 of the Document Editor document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const DocumentTypeItem = ph.object("DocumentTypeItem", {
  description:
    "A document type id (e.g. 'powerhouse/document-drive') attached to the editor with a stable entry id.",
  fields: {
    id: ph.OID({
      required: true,
      description: "Stable identifier for the entry; used to remove it.",
    }),
    documentType: ph.String({
      required: true,
      description:
        "Document type id this editor handles (e.g. 'my-org/invoice').",
    }),
  },
});

export const StatusType = ph.enum("StatusType", {
  description:
    "Lifecycle status of a module definition.\n- DRAFT: still being edited; codegen does not run.\n- CONFIRMED: locked in; codegen produces the corresponding scaffold.",
  values: ["DRAFT", "CONFIRMED"],
});

export const DocumentEditorState = ph.object("DocumentEditorState", {
  description:
    "Configuration for a document editor contributed by the package. The editor is\nregistered against every document type listed in `documentTypes`; Connect picks\nthe first matching editor when opening a document.",
  fields: {
    name: ph.String({
      required: true,
      description:
        "Display name of the editor. Also determines the generated folder name under `editors/`.",
    }),
    documentTypes: ph.list(ph.ref(DocumentTypeItem, { required: true }), {
      required: true,
      description:
        "Document types this editor can edit. Each entry has a stable id so it can be removed individually.",
    }),
    status: ph.ref(StatusType, {
      required: true,
      description:
        "Lifecycle status. While DRAFT the editor definition is editable and codegen is skipped; switching to CONFIRMED triggers scaffold generation.",
    }),
  },
});

export const SetEditorNameInput = ph.input("SetEditorNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const AddDocumentTypeInput = ph.input("AddDocumentTypeInput", {
  fields: {
    id: ph.OID({ required: true }),
    documentType: ph.String({ required: true }),
  },
});

export const RemoveDocumentTypeInput = ph.input("RemoveDocumentTypeInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const SetEditorStatusInput = ph.input("SetEditorStatusInput", {
  fields: { status: ph.ref(StatusType, { required: true }) },
});

export const documentEditorModel = defineDocumentModel({
  id: "powerhouse/document-editor",
  name: "Document Editor",
  description:
    "Declares a document editor (a React UI for editing instances of one or more document models) shipped by a Vetra Reactor Package. Create one Document Editor document per editor, list the document types it can edit, then mark it CONFIRMED to trigger codegen of the editor scaffold under `editors/`. The boilerplate it produces is what you then customize.",
  extension: ".editor",
  version: 1,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: DocumentEditorState,
      initialValue: {
        name: "",
        documentTypes: [],
        status: "DRAFT",
      },
    },
  },
});
