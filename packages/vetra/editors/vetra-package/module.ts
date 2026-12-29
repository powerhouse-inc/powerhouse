import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import type { VetraPackageV2 } from "../../document-models/vetra-package/index.js";
import { lazy } from "react";

/** Document editor module for the "powerhouse/package" document type */
export const VetraPackageEditor: EditorModule<
  DocumentOf<typeof VetraPackageV2>,
  ActionOf<typeof VetraPackageV2>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/package"],
  config: {
    id: "vetra-package-editor",
    name: "Vetra Package Editor",
  },
};
