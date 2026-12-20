/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type { EditorModule, ActionOf, DocumentOf } from "document-model";
import { lazy } from "react";
import type { Workflow } from "document-models/workflow";

type WorkflowAction = ActionOf<typeof Workflow>;
type WorkflowDocument = DocumentOf<typeof Workflow>;

/** Document editor module for the "powerhouse/workflow" document type */
export const WorkflowEditor: EditorModule<WorkflowDocument, WorkflowAction> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/workflow"],
  config: {
    id: "workflow-editor",
    name: "Workflow Editor",
  },
};
