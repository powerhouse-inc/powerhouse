import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import type { AppModuleV1 } from "../../document-models/app-module/index.js";
import { lazy } from "react";

/** Document editor module for the "powerhouse/app" document type */
export const AppEditor: EditorModule<
  DocumentOf<typeof AppModuleV1>,
  ActionOf<typeof AppModuleV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/app"],
  config: {
    id: "app-editor",
    name: "AppEditor",
  },
};
