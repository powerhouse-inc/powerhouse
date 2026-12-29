import type { ActionOf, DocumentOf } from "document-model";
import type { AppModuleV1 } from "../../document-models/app-module/index.js";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import type { EditorProps } from "@powerhousedao/shared/document-model";
import { useSetPHDocumentEditorConfig } from "@powerhousedao/reactor-browser";
import { AppEditorForm } from "./components/AppEditorForm.js";
import { editorConfig } from "./config.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<DocumentOf<typeof AppModuleV1>, ActionOf<typeof AppModuleV1>>) {
  useSetPHDocumentEditorConfig(editorConfig);

  return (
    <div className="bg-background p-6">
      <DocumentToolbar document={document} />
      <AppEditorForm document={document} dispatch={dispatch} />
    </div>
  );
}
