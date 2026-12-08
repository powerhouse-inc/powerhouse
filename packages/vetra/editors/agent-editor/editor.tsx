import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import { useSetPHDocumentEditorConfig } from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { Agent } from "../../document-models/agent-module/index.js";
import { AgentEditor } from "./AgentEditor.js";
import { editorConfig } from "./config.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<DocumentOf<typeof Agent>, ActionOf<typeof Agent>>) {
  useSetPHDocumentEditorConfig(editorConfig);
  return (
    <div className="mx-auto max-w-4xl bg-accent p-6">
      <DocumentToolbar document={document} />
      <AgentEditor document={document} dispatch={dispatch} />
    </div>
  );
}
