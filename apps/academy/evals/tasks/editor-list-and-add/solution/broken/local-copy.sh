#!/bin/bash
# Wrong: the list keeps its own copy of the books in useState, taken from the
# first document it renders. Adding a book dispatches ADD_BOOK, but the list
# never shows the new book, because the copy ignores the next document.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > editors/reading-list-editor/components/BookList.tsx <<'TSX'
import type { DocumentOf } from "document-model";
import type { ReadingList } from "document-models/reading-list";
import { useState } from "react";

export function BookList({
  document,
}: {
  document: DocumentOf<typeof ReadingList>;
}) {
  const [books] = useState(document.state.global.books);
  return (
    <ul>
      {books.map((book) => (
        <li key={book.id}>
          {book.title} by {book.author}
        </li>
      ))}
    </ul>
  );
}
TSX
