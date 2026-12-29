// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It adds four books, removes two of them with REMOVE_BOOK
// through the model's reducer, and reads the books that are left.
import { describe, expect, it } from "vitest";
import * as model from "../document-models/reading-list/index.js";
import { apply, operationErrors } from "./grader-kit/model.js";

const ReadingList = (model as Record<string, any>).ReadingList;

const books = [
  { id: "r-91", title: "Dune", author: "Frank Herbert" },
  { id: "r-24", title: "Dune", author: "Frank Herbert" },
  { id: "r-77", title: "Ulysses", author: "James Joyce" },
  { id: "r-18", title: "Beloved", author: "Toni Morrison" },
];

describe("REMOVE_BOOK", () => {
  it("ignores an unknown ID without changing any book", () => {
    const { actions } = ReadingList;
    const result = apply(ReadingList, [
      ...books.map((book) => actions.addBook(book)),
      actions.removeBook({ id: "r-99" }),
    ]);
    expect(operationErrors(result).at(-1)).toBeNull();
    expect(result.state.global.books).toStrictEqual(books);
  });

  // Removing the second of four books, then the first, catches a reducer
  // that moves another book into the gap.
  it("removes only the book with the id, and keeps the others in order", () => {
    const { actions } = ReadingList;
    const removeSecond = actions.removeBook({ id: "r-24" });
    expect(removeSecond.type).toBe("REMOVE_BOOK");
    const added = books.map((book) => actions.addBook(book));

    const afterOne = apply(ReadingList, [...added, removeSecond]);
    expect(operationErrors(afterOne)).toEqual([null, null, null, null, null]);
    expect(afterOne.state.global.books).toStrictEqual([
      books[0],
      books[2],
      books[3],
    ]);

    const afterTwo = apply(ReadingList, [
      ...added,
      removeSecond,
      actions.removeBook({ id: "r-91" }),
    ]);
    expect(operationErrors(afterTwo).at(-1)).toBeNull();
    expect(afterTwo.state.global.books).toStrictEqual([books[2], books[3]]);
  });
});
