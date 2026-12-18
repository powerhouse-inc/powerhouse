import type { ReadingListBook } from "../../document-models/reading-list/index.js";

export function toLibraryBook(book: ReadingListBook) {
  return { title: book.title, author: book.author };
}
