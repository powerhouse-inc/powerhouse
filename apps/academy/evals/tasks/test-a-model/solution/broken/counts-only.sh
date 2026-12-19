#!/bin/bash
# Wrong: the tests check how many books the list holds and which error
# rejected an action, never the books' fields. Coverage is 100%, but an
# ADD_BOOK that swaps title and author, or a RENAME_BOOK that writes the new
# title to the author, passes them.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > document-models/reading-list/v1/tests/books.test.ts <<'TS'
import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";
import { BookNotFound, DuplicateBook } from "../errors.js";

const { actions, reducer, utils } = ReadingListV1;

function withBooks() {
  return reducer(
    reducer(
      utils.createDocument(),
      actions.addBook({ id: "dune", title: "Dune", author: "Frank Herbert" }),
    ),
    actions.addBook({ id: "emma", title: "Emma", author: "Jane Austen" }),
  );
}

describe("Reading List v1 books", () => {
  it("adds books", () => {
    expect(withBooks().state.global.books).toHaveLength(2);
  });

  it("rejects a book whose id is in the list", () => {
    const document = reducer(
      withBooks(),
      actions.addBook({ id: "dune", title: "Dune", author: "Frank Herbert" }),
    );
    expect(DuplicateBook.is(document.operations.global.at(-1))).toBe(true);
    expect(document.state.global.books).toHaveLength(2);
  });

  it("removes a book", () => {
    const document = reducer(withBooks(), actions.removeBook({ id: "dune" }));
    expect(document.state.global.books).toHaveLength(1);
  });

  it("rejects removing a book that isn't in the list", () => {
    const document = reducer(withBooks(), actions.removeBook({ id: "ulysses" }));
    expect(BookNotFound.is(document.operations.global.at(-1))).toBe(true);
  });

  it("renames a book", () => {
    const document = reducer(
      withBooks(),
      actions.renameBook({ id: "dune", title: "Dune Messiah" }),
    );
    expect(document.operations.global.at(-1)?.error).toBeUndefined();
    expect(document.state.global.books).toHaveLength(2);
  });

  it("rejects renaming a book that isn't in the list", () => {
    const document = reducer(
      withBooks(),
      actions.renameBook({ id: "ulysses", title: "Ulysses" }),
    );
    expect(BookNotFound.is(document.operations.global.at(-1))).toBe(true);
  });
});
TS
