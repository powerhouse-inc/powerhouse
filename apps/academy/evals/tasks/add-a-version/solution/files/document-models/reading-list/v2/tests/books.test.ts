import { describe, expect, it } from "vitest";
import { ReadingListV2 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV2;

describe("Reading List v2 books", () => {
  it("adds books in order, with their year", () => {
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
      actions.addBook({
        id: "emma",
        title: "Emma",
        author: "Jane Austen",
        year: 1815,
      }),
    );
    expect(document.state.global.books).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert", year: 1965 },
      { id: "emma", title: "Emma", author: "Jane Austen", year: 1815 },
    ]);
  });

  it("refuses an input without a year", () => {
    expect(() =>
      actions.addBook({
        id: "dune",
        title: "Dune",
        author: "Frank Herbert",
      } as unknown as Parameters<typeof actions.addBook>[0]),
    ).toThrow();
  });
});
