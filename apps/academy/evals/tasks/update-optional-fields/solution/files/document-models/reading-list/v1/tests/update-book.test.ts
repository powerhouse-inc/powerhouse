import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 UPDATE_BOOK", () => {
  it("changes only the fields it is given", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addBook({ id: "dune", title: "Dnue", author: "Frank Herbert" }),
    );
    document = reducer(
      document,
      actions.updateBook({ id: "dune", title: "Dune" }),
    );
    document = reducer(
      document,
      actions.updateBook({ id: "dune", title: null, author: "F. Herbert" }),
    );
    expect(document.state.global.books).toStrictEqual([
      { id: "dune", title: "Dune", author: "F. Herbert" },
    ]);
  });
});
