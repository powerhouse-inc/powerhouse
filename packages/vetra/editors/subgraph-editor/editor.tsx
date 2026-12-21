import type { ActionOf, DocumentOf } from "document-model";
import { SubgraphModuleV1 } from "../../document-models/subgraph-module/index.js";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import type { EditorProps } from "@powerhousedao/shared/document-model";
import { useSetPHDocumentEditorConfig } from "@powerhousedao/reactor-browser";
import { useCallback } from "react";
import { SubgraphEditorForm } from "./components/SubgraphEditorForm.js";
import { editorConfig } from "./config.js";

const { setSubgraphName, setSubgraphStatus } = SubgraphModuleV1.actions;

export default function Editor({
  document,
  dispatch,
}: EditorProps<
  DocumentOf<typeof SubgraphModuleV1>,
  ActionOf<typeof SubgraphModuleV1>
>) {
  useSetPHDocumentEditorConfig(editorConfig);

  const onNameChange = useCallback(
    (name: string) => {
      if (name === document.state.global.name) return;
      dispatch(setSubgraphName({ name }));
    },
    [document.state.global.name, dispatch],
  );

  const onConfirm = useCallback(() => {
    dispatch(setSubgraphStatus({ status: "CONFIRMED" }));
  }, [dispatch]);

  return (
    <div className="bg-background p-6">
      <DocumentToolbar document={document} />
      <SubgraphEditorForm
        subgraphName={document.state.global.name}
        status={document.state.global.status}
        onNameChange={onNameChange}
        onConfirm={onConfirm}
      />
    </div>
  );
}
