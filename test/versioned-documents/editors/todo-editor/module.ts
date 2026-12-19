/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type * as documentModelTypes from "document-model";
import { lazy } from "react";
import type { Todo as documentModel } from "../../document-models/todo/index.js";

/** Document editor module for the "test/todo" document type */
export const TodoEditor: documentModelTypes.EditorModule<
  documentModelTypes.DocumentOf<typeof documentModel>,
  documentModelTypes.ActionOf<typeof documentModel>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["test/todo"],
  config: {
    id: "todo-editor",
    name: "TodoEditor",
  },
};
