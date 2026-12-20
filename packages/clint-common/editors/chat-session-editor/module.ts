/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type * as documentModelTypes from "document-model";
import { lazy } from "react";
import type { ChatSession as documentModel } from "../../document-models/chat-session/index.js";

/** Document editor module for the "powerhouse/chat-session" document type */
export const ChatSessionEditor: documentModelTypes.EditorModule<
  documentModelTypes.DocumentOf<typeof documentModel>,
  documentModelTypes.ActionOf<typeof documentModel>
> = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/chat-session"],
  config: {
    id: "chat-session-editor",
    name: "chat-session-editor",
  },
};
