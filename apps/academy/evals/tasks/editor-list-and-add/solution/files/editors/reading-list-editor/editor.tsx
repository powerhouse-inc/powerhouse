import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { ReadingList } from "document-models/reading-list";
import { AddBookForm } from "./components/AddBookForm.js";
import { BookList } from "./components/BookList.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<DocumentOf<typeof ReadingList>, ActionOf<typeof ReadingList>>) {
  return (
    <div className="mx-auto max-w-4xl bg-background p-6">
      <DocumentToolbar document={document} />
      <div className="ph-default-styles">
        <BookList document={document} />
        <AddBookForm dispatch={dispatch} />
      </div>
    </div>
  );
}
