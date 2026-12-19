import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { generateId } from "document-model";
import { ReadingList } from "document-models/reading-list";
import { useState } from "react";

type Props = Pick<
  EditorProps<DocumentOf<typeof ReadingList>, ActionOf<typeof ReadingList>>,
  "dispatch"
>;

export function AddBookForm({ dispatch }: Props) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");

  return (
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
        Book title
        <input
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label>
        Author name
        <input
          type="text"
          value={author}
          onChange={(event) => setAuthor(event.target.value)}
        />
      </label>
      <button type="submit">Add to list</button>
    </form>
  );
}
