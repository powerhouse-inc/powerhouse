import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import type { DocumentEditorV1 } from "../../document-models/document-editor/index.js";
import { lazy } from "react";

/** Document editor module for the "powerhouse/document-editor" document type */
export const DocumentEditorEditor: EditorModule<
  DocumentOf<typeof DocumentEditorV1>,
  ActionOf<typeof DocumentEditorV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/document-editor"],
  config: {
    id: "document-editor-editor",
    name: "Document Editor Editor",
  },
};
