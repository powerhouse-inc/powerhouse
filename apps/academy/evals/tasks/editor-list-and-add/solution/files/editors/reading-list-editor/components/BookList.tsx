import type { DocumentOf } from "document-model";
import type { ReadingList } from "document-models/reading-list";

export function BookList({
  document,
}: {
  document: DocumentOf<typeof ReadingList>;
}) {
  const { books } = document.state.global;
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
