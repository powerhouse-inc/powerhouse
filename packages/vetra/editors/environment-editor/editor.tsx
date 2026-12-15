import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import { useSetPHDocumentEditorConfig } from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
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
  return (
    <div className="mx-auto max-w-4xl space-y-4 bg-accent p-6">
      <DocumentToolbar document={document} />
      <StatusSection state={state} />
      <VerdictsSection state={state} operations={document.operations.global} />
      {!state.admitted && <AddressForm state={state} dispatch={dispatch} />}
      <ControlForms state={state} dispatch={dispatch} />
      <PeopleForms state={state} dispatch={dispatch} />
      <SettingsForms state={state} dispatch={dispatch} />
    </div>
  );
}
