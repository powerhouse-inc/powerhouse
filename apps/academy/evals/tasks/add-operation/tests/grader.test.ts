// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It adds four books, removes two of them with REMOVE_BOOK
// through the model's reducer, and reads the books that are left.
import { describe, expect, it } from "vitest";
import * as model from "../document-models/reading-list/index.js";
import { apply, operationErrors } from "./grader-kit/model.js";

const ReadingList = (model as Record<string, any>).ReadingList;

const books = [
  { id: "dune", title: "Dune", author: "Frank Herbert" },
  { id: "emma", title: "Emma", author: "Jane Austen" },
  { id: "ulysses", title: "Ulysses", author: "James Joyce" },
  { id: "beloved", title: "Beloved", author: "Toni Morrison" },
];

describe("REMOVE_BOOK", () => {
  // Removing the second of four books, then the first, catches a reducer
  // that moves another book into the gap.
  it("removes only the book with the id, and keeps the others in order", () => {
    const { actions } = ReadingList;
    const removeEmma = actions.removeBook({ id: "emma" });
    expect(removeEmma.type).toBe("REMOVE_BOOK");
    const added = books.map((book) => actions.addBook(book));

    const afterOne = apply(ReadingList, [...added, removeEmma]);
    expect(operationErrors(afterOne)).toEqual([null, null, null, null, null]);
    expect(afterOne.state.global.books).toStrictEqual([
      books[0],
      books[2],
      books[3],
    ]);

    const afterTwo = apply(ReadingList, [
      ...added,
      removeEmma,
      actions.removeBook({ id: "dune" }),
    ]);
    expect(operationErrors(afterTwo).at(-1)).toBeNull();
    expect(afterTwo.state.global.books).toStrictEqual([books[2], books[3]]);
  });
});
