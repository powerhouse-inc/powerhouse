// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It dispatches ADD_BOOK with and without a year through the
// model's reducer and reads the books it stored.
import { describe, expect, it } from "vitest";
import * as model from "../document-models/reading-list/index.js";
import { apply, operationErrors } from "./grader-kit/model.js";

const ReadingList = (model as Record<string, any>).ReadingList;

describe("the reading-list year", () => {
  it("leaves a new reading list with no books", () => {
    expect(ReadingList.utils.createDocument().state.global).toStrictEqual({
      books: [],
    });
  });

  it("is stored by ADD_BOOK, and is null when ADD_BOOK has none", () => {
    const { actions } = ReadingList;
    const withYear = actions.addBook({
      id: "dune",
      title: "Dune",
      author: "Frank Herbert",
      year: 1965,
    });
    expect(withYear.type).toBe("ADD_BOOK");
    const document = apply(ReadingList, [
      withYear,
      actions.addBook({ id: "emma", title: "Emma", author: "Jane Austen" }),
    ]);
    expect(operationErrors(document)).toEqual([null, null]);
    expect(document.state.global.books).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert", year: 1965 },
      { id: "emma", title: "Emma", author: "Jane Austen", year: null },
    ]);
  });
});
