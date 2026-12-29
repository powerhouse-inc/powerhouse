import type { ProblemSheetV1 } from "../../document-models/problem-sheet/index.js";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import { ProblemSheetEditor } from "./ProblemSheetEditor.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<
  DocumentOf<typeof ProblemSheetV1>,
  ActionOf<typeof ProblemSheetV1>
>) {
  return (
    <div className="mx-auto max-w-4xl bg-accent p-6">
      <DocumentToolbar document={document} />
      <ProblemSheetEditor document={document} dispatch={dispatch} />
    </div>
  );
}
