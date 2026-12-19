import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";
import { EmptyTitle } from "../errors.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 ADD_BOOK with an empty title", () => {
  it("is rejected with EmptyTitle and changes nothing", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addBook({ id: "dune", title: "Dune", author: "Frank Herbert" }),
    );
    document = reducer(
      document,
      actions.addBook({ id: "blank", title: "", author: "Nobody" }),
    );
    const operation = document.operations.global.at(-1);
    expect(operation?.error).toBe("A book needs a title.");
    expect(EmptyTitle.is(operation)).toBe(true);
    expect(document.state.global.books).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert" },
    ]);
  });
});
