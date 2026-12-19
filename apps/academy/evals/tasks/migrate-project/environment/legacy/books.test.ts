import { describe, expect, it } from "vitest";
import { actions, reducer, utils } from "../index.js";

describe("Reading List books", () => {
  it("adds books in order", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addBook({ id: "dune", title: "Dune", author: "Frank Herbert" }),
    );
    document = reducer(
      document,
      actions.addBook({ id: "emma", title: "Emma", author: "Jane Austen" }),
    );
    expect(document.state.global.books).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert" },
      { id: "emma", title: "Emma", author: "Jane Austen" },
    ]);
  });
});
