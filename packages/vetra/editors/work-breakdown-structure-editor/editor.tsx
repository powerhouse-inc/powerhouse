import type { WorkBreakdownStructureV1 } from "../../document-models/work-breakdown-structure/index.js";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import { WorkBreakdownStructureEditor } from "./WorkBreakdownStructureEditor.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<
  DocumentOf<typeof WorkBreakdownStructureV1>,
  ActionOf<typeof WorkBreakdownStructureV1>
>) {
  return (
    <div className="mx-auto max-w-4xl bg-accent p-6">
      <DocumentToolbar document={document} />
      <WorkBreakdownStructureEditor document={document} dispatch={dispatch} />
    </div>
  );
}
