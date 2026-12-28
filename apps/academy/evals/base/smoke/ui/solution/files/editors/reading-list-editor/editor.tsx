import { useSelectedDocumentOfType } from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf } from "document-model";
import { generateId } from "document-model";
import { useState } from "react";
import { ReadingList } from "../../document-models/reading-list/index.js";

export default function Editor() {
  const [document, dispatch] = useSelectedDocumentOfType<
    DocumentOf<typeof ReadingList>,
    ActionOf<typeof ReadingList>
  >("project/reading-list");
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");

  return (
    <div>
      <ul>
        {document.state.global.books.map((book) => (
          <li key={book.id}>
            {book.title} by {book.author}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          dispatch(
            ReadingList.actions.addBook({ id: generateId(), title, author }),
          );
          setTitle("");
          setAuthor("");
        }}
      >
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Author
          <input value={author} onChange={(e) => setAuthor(e.target.value)} />
        </label>
        <button type="submit">Add book</button>
      </form>
    </div>
  );
}
