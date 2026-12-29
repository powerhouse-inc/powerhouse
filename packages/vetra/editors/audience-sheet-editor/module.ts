import type { AudienceSheetV1 } from "../../document-models/audience-sheet/index.js";
import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import { lazy } from "react";

/** Document editor module for the "powerhouse/audience-sheet" document type */
export const AudienceSheetEditor: EditorModule<
  DocumentOf<typeof AudienceSheetV1>,
  ActionOf<typeof AudienceSheetV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/audience-sheet"],
  config: {
    id: "audience-sheet-editor",
    name: "Audience Sheet Editor",
  },
};
