import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 REMOVE_BOOK", () => {
  it("removes only the book with the id, keeping the order", () => {
    let document = utils.createDocument();
    for (const book of [
      { id: "dune", title: "Dune", author: "Frank Herbert" },
      { id: "emma", title: "Emma", author: "Jane Austen" },
      { id: "ulysses", title: "Ulysses", author: "James Joyce" },
      { id: "beloved", title: "Beloved", author: "Toni Morrison" },
    ]) {
      document = reducer(document, actions.addBook(book));
    }
    document = reducer(document, actions.removeBook({ id: "emma" }));
    expect(document.operations.global.at(-1)?.error).toBeUndefined();
    expect(document.state.global.books.map((book) => book.id)).toStrictEqual([
      "dune",
      "ulysses",
      "beloved",
    ]);
  });
});
