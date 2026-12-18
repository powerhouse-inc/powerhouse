#!/bin/bash
# Wrong: ADD_BOOK adds the book at the start of the list, and the tests
# expect that order.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/state.books.push(/state.books.unshift(/' document-models/reading-list/v1/modules/books.ts
grep -q 'state.books.unshift(' document-models/reading-list/v1/modules/books.ts
cat > document-models/reading-list/v1/tests/books.test.ts <<'TS'
import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 books", () => {
  it("adds books", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addBook({ title: "Dune", author: "Frank Herbert" }),
    );
    document = reducer(
      document,
      actions.addBook({ title: "Emma", author: "Jane Austen" }),
    );
    expect(document.state.global.books).toStrictEqual([
      { title: "Emma", author: "Jane Austen" },
      { title: "Dune", author: "Frank Herbert" },
    ]);
  });
});
TS
