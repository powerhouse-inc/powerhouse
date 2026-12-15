import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import {
  useDocumentOperations,
  useSetPHDocumentEditorConfig,
} from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { useEffect } from "react";
import type { Environment } from "../../document-models/environment/index.js";
import { ControlForms, AddressForm } from "./components/ControlForms.js";
import { PeopleForms } from "./components/PeopleForms.js";
import { SettingsForms } from "./components/SettingsForms.js";
import { StatusSection, VerdictsSection } from "./components/StatusSections.js";
import { editorConfig } from "./config.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<DocumentOf<typeof Environment>, ActionOf<typeof Environment>>) {
  useSetPHDocumentEditorConfig(editorConfig);
  const state = document.state.global;
  // The document comes without its operations: the verdicts' come from the
  // operations cache, every page of them, or from the document where that serves none.
  const history = useDocumentOperations(document.header.id, "global");
  const { hasNextPage, isLoading, fetchNextPage } = history;
  useEffect(() => {
    if (hasNextPage && !isLoading) fetchNextPage();
  }, [hasNextPage, isLoading, fetchNextPage]);
  const operations =
    history.operations.length > 0
      ? history.operations
      : document.operations.global;
  return (
    <div className="mx-auto max-w-4xl space-y-4 bg-accent p-6">
      <DocumentToolbar document={document} />
      <StatusSection state={state} />
      <VerdictsSection state={state} operations={operations} />
      {!state.admitted && <AddressForm state={state} dispatch={dispatch} />}
      <ControlForms state={state} dispatch={dispatch} />
      <PeopleForms state={state} dispatch={dispatch} />
      <SettingsForms state={state} dispatch={dispatch} />
    </div>
  );
}
