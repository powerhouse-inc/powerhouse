import type { ActionOf, DocumentOf, InputOf } from "document-model";
import { DocumentEditorV1 } from "../../document-models/document-editor/index.js";
import type * as declared from "../../document-models/document-editor/v1/definition.js";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import type { EditorProps } from "@powerhousedao/shared/document-model";
import { useSetPHDocumentEditorConfig } from "@powerhousedao/reactor-browser";
import { useCallback } from "react";
import { DocumentEditorForm } from "./components/DocumentEditorForm.js";
import { editorConfig } from "./config.js";

type AddDocumentTypeInput = InputOf<typeof declared.AddDocumentTypeInput>;
type RemoveDocumentTypeInput = InputOf<typeof declared.RemoveDocumentTypeInput>;
const { addDocumentType, removeDocumentType, setEditorName, setEditorStatus } =
  DocumentEditorV1.actions;

export default function Editor({
  document,
  dispatch,
}: EditorProps<
  DocumentOf<typeof DocumentEditorV1>,
  ActionOf<typeof DocumentEditorV1>
>) {
  useSetPHDocumentEditorConfig(editorConfig);

  const onEditorNameChange = useCallback(
    (name: string) => {
      if (!document.state.global.name && !name) return;
      if (name === document.state.global.name) return;

      dispatch(setEditorName({ name }));
    },
    [document.state.global.name, dispatch],
  );

  const onAddDocumentType = useCallback(
    (input: AddDocumentTypeInput) => {
      dispatch(addDocumentType(input));
    },
    [dispatch],
  );

  const onRemoveDocumentType = useCallback(
    (input: RemoveDocumentTypeInput) => {
      dispatch(removeDocumentType(input));
    },
    [dispatch],
  );

  const onConfirm = useCallback(() => {
    dispatch(setEditorStatus({ status: "CONFIRMED" }));
  }, [dispatch]);

  return (
    <div className="bg-background p-6">
      <DocumentToolbar document={document} />
      <DocumentEditorForm
        status={document.state.global.status}
        editorName={document.state.global.name}
        documentTypes={document.state.global.documentTypes}
        onEditorNameChange={onEditorNameChange}
        onAddDocumentType={onAddDocumentType}
        onRemoveDocumentType={onRemoveDocumentType}
        onConfirm={onConfirm}
      />
    </div>
  );
}
