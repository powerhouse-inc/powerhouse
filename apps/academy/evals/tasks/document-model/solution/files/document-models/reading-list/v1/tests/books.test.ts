import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 books", () => {
  it("adds books in order", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addBook({ title: "Dune", author: "Frank Herbert" }),
    );
    document = reducer(
      document,
      actions.addBook({ title: "Emma", author: "Jane Austen" }),
    );
    expect(document.state.global.books).toStrictEqual([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Emma", author: "Jane Austen" },
    ]);
  });

  it("refuses an input without an author", () => {
    expect(() =>
      actions.addBook({ title: "Dune" } as unknown as {
        title: string;
        author: string;
      }),
    ).toThrow();
  });
});
