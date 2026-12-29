import type { ProblemSheetV1 } from "../../document-models/problem-sheet/index.js";
import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import { lazy } from "react";

/** Document editor module for the "powerhouse/problem-sheet" document type */
export const ProblemSheetEditor: EditorModule<
  DocumentOf<typeof ProblemSheetV1>,
  ActionOf<typeof ProblemSheetV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/problem-sheet"],
  config: {
    id: "problem-sheet-editor",
    name: "Problem Sheet Editor",
  },
};
