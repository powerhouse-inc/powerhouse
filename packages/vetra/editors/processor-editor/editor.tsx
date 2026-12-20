import type { ActionOf, DocumentOf } from "document-model";
import { ProcessorModuleV1 } from "../../document-models/processor-module/index.js";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import type { EditorProps } from "@powerhousedao/shared/document-model";
import { useSetPHDocumentEditorConfig } from "@powerhousedao/reactor-browser";
import type {
  ProcessorApp,
  ProcessorApps,
} from "@powerhousedao/shared/processors";
import { useCallback } from "react";
import { ProcessorEditorForm } from "./components/ProcessorEditorForm.js";
import { editorConfig } from "./config.js";

const {
  addDocumentType,
  addProcessorApp,
  removeDocumentType,
  removeProcessorApp,
  setProcessorName,
  setProcessorStatus,
  setProcessorType,
} = ProcessorModuleV1.actions;

export default function Editor({
  document,
  dispatch,
}: EditorProps<
  DocumentOf<typeof ProcessorModuleV1>,
  ActionOf<typeof ProcessorModuleV1>
>) {
  useSetPHDocumentEditorConfig(editorConfig);

  const onConfirm = useCallback(() => {
    // Dispatch all actions at once
    dispatch([setProcessorStatus({ status: "CONFIRMED" })]);
  }, [dispatch]);

  const onNameChange = useCallback(
    (name: string) => {
      if (name === document.state.global.name) return;
      dispatch(setProcessorName({ name }));
    },
    [document.state.global.name, dispatch],
  );

  const onTypeChange = useCallback(
    (type: string) => {
      if (type === document.state.global.type) return;
      dispatch(setProcessorType({ type }));
    },
    [document.state.global.type, dispatch],
  );

  const onAddDocumentType = useCallback(
    (id: string, documentType: string) => {
      dispatch(addDocumentType({ id, documentType }));
    },
    [dispatch],
  );

  const onRemoveDocumentType = useCallback(
    (id: string) => {
      dispatch(removeDocumentType({ id }));
    },
    [dispatch],
  );

  const onAddProcessorApp = useCallback(
    (processorApp: ProcessorApp) => {
      dispatch(addProcessorApp({ processorApp }));
    },
    [dispatch],
  );

  const onRemoveProcessorApp = useCallback(
    (processorApp: ProcessorApp) => {
      dispatch(removeProcessorApp({ processorApp }));
    },
    [dispatch],
  );

  return (
    <div className="bg-background p-6">
      <DocumentToolbar document={document} />
      <ProcessorEditorForm
        onNameChange={onNameChange}
        onTypeChange={onTypeChange}
        onAddDocumentType={onAddDocumentType}
        onRemoveDocumentType={onRemoveDocumentType}
        onAddProcessorApp={onAddProcessorApp}
        onRemoveProcessorApp={onRemoveProcessorApp}
        status={document.state.global.status}
        processorName={document.state.global.name}
        processorType={document.state.global.type}
        documentTypes={document.state.global.documentTypes}
        processorApps={document.state.global.processorApps as ProcessorApps}
        onConfirm={onConfirm}
      />
    </div>
  );
}
