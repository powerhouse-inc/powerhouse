import type { WorkBreakdownStructureV1 } from "../../document-models/work-breakdown-structure/index.js";
import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import { lazy } from "react";

/** Document editor module for the "powerhouse/work-breakdown-structure" document type */
export const WorkBreakdownStructureEditor: EditorModule<
  DocumentOf<typeof WorkBreakdownStructureV1>,
  ActionOf<typeof WorkBreakdownStructureV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/work-breakdown-structure"],
  config: {
    id: "work-breakdown-structure-editor",
    name: "Work Breakdown Structure Editor",
  },
};
