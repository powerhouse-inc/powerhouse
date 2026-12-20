import type { FeatureV1 } from "../../document-models/feature/index.js";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import { FeatureEditor } from "./FeatureEditor.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<DocumentOf<typeof FeatureV1>, ActionOf<typeof FeatureV1>>) {
  return (
    <div className="mx-auto max-w-4xl bg-accent p-6">
      <DocumentToolbar document={document} />
      <FeatureEditor document={document} dispatch={dispatch} />
    </div>
  );
}
