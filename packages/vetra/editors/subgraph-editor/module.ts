import type { ActionOf, DocumentOf, EditorModule } from "document-model";
import type { SubgraphModuleV1 } from "../../document-models/subgraph-module/index.js";
import { lazy } from "react";

/** Document editor module for the "powerhouse/subgraph" document type */
export const SubgraphModuleEditor: EditorModule<
  DocumentOf<typeof SubgraphModuleV1>,
  ActionOf<typeof SubgraphModuleV1>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/subgraph"],
  config: {
    id: "subgraph-module-editor",
    name: "Subgraph Module Editor",
  },
};
