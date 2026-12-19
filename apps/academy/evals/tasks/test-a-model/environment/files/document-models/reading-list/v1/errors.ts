import { ph } from "document-model";

export const DuplicateBook = ph.error("DuplicateBook", {
  description: "A book with the given id is already in the list.",
});

export const BookNotFound = ph.error("BookNotFound", {
  description: "No book has the given id.",
});
