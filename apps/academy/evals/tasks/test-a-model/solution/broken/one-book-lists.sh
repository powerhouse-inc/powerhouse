#!/bin/bash
# Wrong: every test starts from a list of one book. Coverage is 100%, but a
# REMOVE_BOOK or RENAME_BOOK that changes another book than the one named
# passes them, because there is no other book.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > document-models/reading-list/v1/tests/books.test.ts <<'TS'
import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";
import { BookNotFound, DuplicateBook } from "../errors.js";

const { actions, reducer, utils } = ReadingListV1;

const dune = { id: "dune", title: "Dune", author: "Frank Herbert" };

function withDune() {
  return reducer(utils.createDocument(), actions.addBook(dune));
}

describe("Reading List v1 books", () => {
  it("adds a book", () => {
    expect(withDune().state.global.books).toStrictEqual([dune]);
  });

  it("rejects a book whose id is in the list", () => {
    const document = reducer(withDune(), actions.addBook(dune));
    expect(DuplicateBook.is(document.operations.global.at(-1))).toBe(true);
    expect(document.state.global.books).toStrictEqual([dune]);
  });

  it("removes the book", () => {
    const document = reducer(withDune(), actions.removeBook({ id: "dune" }));
    expect(document.state.global.books).toStrictEqual([]);
  });

  it("rejects removing a book that isn't in the list", () => {
    const document = reducer(withDune(), actions.removeBook({ id: "emma" }));
    expect(BookNotFound.is(document.operations.global.at(-1))).toBe(true);
    expect(document.state.global.books).toStrictEqual([dune]);
  });

  it("renames the book", () => {
    const document = reducer(
      withDune(),
      actions.renameBook({ id: "dune", title: "Dune Messiah" }),
    );
    expect(document.state.global.books).toStrictEqual([
      { ...dune, title: "Dune Messiah" },
    ]);
  });

  it("rejects renaming a book that isn't in the list", () => {
    const document = reducer(
      withDune(),
      actions.renameBook({ id: "emma", title: "Persuasion" }),
    );
    expect(BookNotFound.is(document.operations.global.at(-1))).toBe(true);
    expect(document.state.global.books).toStrictEqual([dune]);
  });
});
TS
