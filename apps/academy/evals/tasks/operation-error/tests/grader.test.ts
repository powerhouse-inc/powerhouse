// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It dispatches ADD_BOOK with an empty title through the
// model's reducer, on a document from utils.createDocument(), which records
// the error's name and code on the operation, and keeps any change a reducer
// made before it threw.
import { describe, expect, it } from "vitest";
import * as model from "../document-models/reading-list/index.js";
import { apply, operationErrors } from "./grader-kit/model.js";

const ReadingList = (model as Record<string, any>).ReadingList;

const dune = { id: "dune", title: "Dune", author: "Frank Herbert" };

describe("ADD_BOOK with an empty title", () => {
  it("is refused with EmptyTitle and leaves the books as they were", () => {
    const { actions } = ReadingList;
    const document = apply(ReadingList, [
      actions.addBook(dune),
      actions.addBook({ id: "blank", title: "", author: "Nobody" }),
    ]);
    const [added, refused] = operationErrors(document);
    expect(added, "ADD_BOOK with a title was refused").toBeNull();
    expect(refused, "ADD_BOOK with an empty title was accepted").toBeTypeOf(
      "string",
    );
    const operation = document.operations.global.at(-1);
    expect({
      errorName: operation.errorName,
      errorCode: operation.errorCode,
    }).toEqual({ errorName: "EmptyTitle", errorCode: "EMPTY_TITLE" });
    expect(document.state.global.books).toStrictEqual([dune]);
  });
});
