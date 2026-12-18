#!/bin/bash
# Wrong: the tests check the main path of each operation and never the errors,
# so branch coverage is below 95% and a reducer that accepts a duplicate or a
# missing id passes them.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > document-models/reading-list/v1/tests/books.test.ts <<'TS'
import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

const dune = { id: "dune", title: "Dune", author: "Frank Herbert" };
const emma = { id: "emma", title: "Emma", author: "Jane Austen" };

function withBooks() {
  return reducer(
    reducer(utils.createDocument(), actions.addBook(dune)),
    actions.addBook(emma),
  );
}

describe("Reading List v1 books", () => {
  it("adds books in order", () => {
    expect(withBooks().state.global.books).toStrictEqual([dune, emma]);
  });

  it("removes the book with the id", () => {
    const document = reducer(withBooks(), actions.removeBook({ id: "dune" }));
    expect(document.state.global.books).toStrictEqual([emma]);
  });

  it("renames the book with the id", () => {
    const document = reducer(
      withBooks(),
      actions.renameBook({ id: "dune", title: "Dune Messiah" }),
    );
    expect(document.state.global.books).toStrictEqual([
      { ...dune, title: "Dune Messiah" },
      emma,
    ]);
  });
});
TS
