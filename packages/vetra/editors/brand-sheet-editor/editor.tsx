import type { BrandSheetV1 } from "../../document-models/brand-sheet/index.js";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import { BrandSheetEditor } from "./BrandSheetEditor.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<
  DocumentOf<typeof BrandSheetV1>,
  ActionOf<typeof BrandSheetV1>
>) {
  return (
    <div className="mx-auto max-w-4xl bg-accent p-6">
      <DocumentToolbar document={document} />
      <BrandSheetEditor document={document} dispatch={dispatch} />
    </div>
  );
}
