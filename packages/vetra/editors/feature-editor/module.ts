import type { FeatureV1 } from "../../document-models/feature/index.js";
import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import { lazy } from "react";

/** Document editor module for the "powerhouse/feature" document type */
export const FeatureEditor: EditorModule<
  DocumentOf<typeof FeatureV1>,
  ActionOf<typeof FeatureV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/feature"],
  config: {
    id: "feature-editor",
    name: "Feature Editor",
  },
};
