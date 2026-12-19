import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";
import { BookNotFound, DuplicateBook } from "../errors.js";

const { actions, reducer, utils } = ReadingListV1;

const dune = { id: "dune", title: "Dune", author: "Frank Herbert" };
const emma = { id: "emma", title: "Emma", author: "Jane Austen" };

function withBooks() {
  return reducer(
    reducer(utils.createDocument(), actions.addBook(dune)),
    actions.addBook(emma),
  );
}

describe("Reading List v1 books", () => {
  it("adds books in order", () => {
    const document = withBooks();
    expect(document.state.global.books).toStrictEqual([dune, emma]);
  });

  it("rejects a book whose id is in the list", () => {
    const document = reducer(
      withBooks(),
      actions.addBook({ id: "dune", title: "Children of Dune", author: "FH" }),
    );
    const operation = document.operations.global.at(-1);
    expect(DuplicateBook.is(operation)).toBe(true);
    expect(document.state.global.books).toStrictEqual([dune, emma]);
  });

  it("removes the book with the id", () => {
    const first = reducer(withBooks(), actions.removeBook({ id: "dune" }));
    expect(first.state.global.books).toStrictEqual([emma]);
    const last = reducer(withBooks(), actions.removeBook({ id: "emma" }));
    expect(last.state.global.books).toStrictEqual([dune]);
  });

  it("rejects removing a book that isn't in the list", () => {
    const document = reducer(
      withBooks(),
      actions.removeBook({ id: "ulysses" }),
    );
    const operation = document.operations.global.at(-1);
    expect(BookNotFound.is(operation)).toBe(true);
    expect(document.state.global.books).toStrictEqual([dune, emma]);
  });

  it("renames the book with the id", () => {
    const first = reducer(
      withBooks(),
      actions.renameBook({ id: "dune", title: "Dune Messiah" }),
    );
    expect(first.state.global.books).toStrictEqual([
      { ...dune, title: "Dune Messiah" },
      emma,
    ]);
    const last = reducer(
      withBooks(),
      actions.renameBook({ id: "emma", title: "Persuasion" }),
    );
    expect(last.state.global.books).toStrictEqual([
      dune,
      { ...emma, title: "Persuasion" },
    ]);
  });

  it("rejects renaming a book that isn't in the list", () => {
    const document = reducer(
      withBooks(),
      actions.renameBook({ id: "ulysses", title: "Ulysses" }),
    );
    const operation = document.operations.global.at(-1);
    expect(BookNotFound.is(operation)).toBe(true);
    expect(document.state.global.books).toStrictEqual([dune, emma]);
  });

  it("refuses an input without an author", () => {
    expect(() =>
      actions.addBook({ id: "dune", title: "Dune" } as unknown as typeof dune),
    ).toThrow();
  });
});
