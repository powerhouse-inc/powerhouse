/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type { EditorModule, ActionOf, DocumentOf } from "document-model";
import { lazy } from "react";
import type { Connection } from "document-models/connection";

type ConnectionAction = ActionOf<typeof Connection>;
type ConnectionDocument = DocumentOf<typeof Connection>;

/** Document editor module for the "powerhouse/connection" document type */
export const ConnectionEditor: EditorModule<
  ConnectionDocument,
  ConnectionAction
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/connection"],
  config: {
    id: "connection-editor",
    name: "Connection Editor",
  },
};
