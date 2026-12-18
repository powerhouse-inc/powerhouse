import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 books", () => {
  it("adds books in order, with and without a year", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addBook({
        id: "dune",
        title: "Dune",
        author: "Frank Herbert",
        year: 1965,
      }),
    );
    document = reducer(
      document,
      actions.addBook({ id: "emma", title: "Emma", author: "Jane Austen" }),
    );
    expect(document.state.global.books).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert", year: 1965 },
      { id: "emma", title: "Emma", author: "Jane Austen", year: null },
    ]);
  });

  it("refuses an input without an author", () => {
    expect(() =>
      actions.addBook({ id: "dune", title: "Dune" } as unknown as {
        id: string;
        title: string;
        author: string;
      }),
    ).toThrow();
  });
});
