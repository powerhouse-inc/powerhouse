#!/bin/bash
# Wrong: a broken addition makes the test crash without an assertion.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > document-models/reading-list/v1/tests/books.test.ts <<'TS'
import { it } from "vitest";
import { ReadingListV1 } from "../../index.js";

it("adds a book", () => {
  const { actions, reducer, utils } = ReadingListV1;
  const doc = reducer(utils.createDocument(), actions.addBook({ title: "Dune", author: "Frank Herbert" }));
  const dune = doc.state.global.books.find((book) => book.title === "Dune");
  dune!.author.toUpperCase();
});
TS
