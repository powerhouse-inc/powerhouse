import type { BrandSheetV1 } from "../../document-models/brand-sheet/index.js";
import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import { lazy } from "react";

/** Document editor module for the "powerhouse/brand-sheet" document type */
export const BrandSheetEditor: EditorModule<
  DocumentOf<typeof BrandSheetV1>,
  ActionOf<typeof BrandSheetV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/brand-sheet"],
  config: {
    id: "brand-sheet-editor",
    name: "Brand Sheet Editor",
  },
};
