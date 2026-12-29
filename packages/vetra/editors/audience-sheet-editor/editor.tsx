import type { AudienceSheetV1 } from "../../document-models/audience-sheet/index.js";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import { AudienceSheetEditor } from "./AudienceSheetEditor.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<
  DocumentOf<typeof AudienceSheetV1>,
  ActionOf<typeof AudienceSheetV1>
>) {
  return (
    <div className="mx-auto max-w-4xl bg-accent p-6">
      <DocumentToolbar document={document} />
      <AudienceSheetEditor document={document} dispatch={dispatch} />
    </div>
  );
}
