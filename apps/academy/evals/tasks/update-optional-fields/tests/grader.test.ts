// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It dispatches UPDATE_BOOK through the model's reducer
// with a field left out and with a field sent as null, and reads the books.
import { describe, expect, it } from "vitest";
import * as model from "../document-models/reading-list/index.js";
import { apply, operationErrors } from "./grader-kit/model.js";

const ReadingList = (model as Record<string, any>).ReadingList;

const dune = { id: "dune", title: "Dnue", author: "Frank Herbert" };
const emma = { id: "book-82", title: "Emma", author: "Jane Austen" };

function update(input: Record<string, unknown>) {
  const { actions } = ReadingList;
  const action = actions.updateBook(input);
  expect(action.type).toBe("UPDATE_BOOK");
  const document = apply(ReadingList, [
    actions.addBook(dune),
    actions.addBook(emma),
    action,
  ]);
  expect(operationErrors(document)).toEqual([null, null, null]);
  return document.state.global.books;
}

describe("UPDATE_BOOK", () => {
  it("sets a field it is given and keeps a field left out", () => {
    expect(update({ id: "dune", title: "Dune" })).toStrictEqual([
      { ...dune, title: "Dune" },
      emma,
    ]);
    expect(update({ id: "dune", author: "F. Herbert" })).toStrictEqual([
      { ...dune, author: "F. Herbert" },
      emma,
    ]);
  });

  it("updates both fields of the selected second book only", () => {
    const replacement = {
      id: emma.id,
      title: "Persuasion",
      author: "J. Austen",
    };
    expect(update(replacement)).toStrictEqual([dune, replacement]);
  });

  it("keeps a field sent as null", () => {
    expect(
      update({ id: "dune", title: null, author: "F. Herbert" }),
    ).toStrictEqual([{ ...dune, author: "F. Herbert" }, emma]);
    expect(update({ id: "dune", title: "Dune", author: null })).toStrictEqual([
      { ...dune, title: "Dune" },
      emma,
    ]);
  });
});
