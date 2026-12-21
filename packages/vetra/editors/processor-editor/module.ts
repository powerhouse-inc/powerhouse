import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import type { ProcessorModuleV1 } from "../../document-models/processor-module/index.js";
import { lazy } from "react";

/** Document editor module for the "powerhouse/processor" document type */
export const ProcessorModuleEditor: EditorModule<
  DocumentOf<typeof ProcessorModuleV1>,
  ActionOf<typeof ProcessorModuleV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/processor"],
  config: {
    id: "processor-module-editor",
    name: "Processor Module Editor",
  },
};
