import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import { lazy } from "react";
import type { Environment } from "../../document-models/environment/index.js";

/** Document editor module for the "vetra-labs/environment" document type */
export const EnvironmentEditor: EditorModule<
  DocumentOf<typeof Environment>,
  ActionOf<typeof Environment>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["vetra-labs/environment"],
  config: {
    id: "environment-editor",
    name: "Environment Editor",
  },
};
