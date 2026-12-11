import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import { lazy } from "react";
import type { Agent } from "../../document-models/agent-module/index.js";

/** Document editor module for the "powerhouse/agent" document type */
export const AgentEditorModule: EditorModule<
  DocumentOf<typeof Agent>,
  ActionOf<typeof Agent>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/agent"],
  config: {
    id: "agent-editor",
    name: "Agent",
  },
};
