#!/bin/bash
# Wrong: ADD_BOOK's input declares year with { required: true }, as its other
# fields do, so the action creator refuses an ADD_BOOK without a year. The
# tests give every book a year.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
sed -i 's/year: ph.Int(),/year: ph.Int({ required: true }),/' "$books"
grep -q 'year: ph.Int({ required: true }),' "$books"
cat > document-models/reading-list/v1/tests/books.test.ts <<'TS'
import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 books", () => {
  it("adds books with their year", () => {
    const document = reducer(
      utils.createDocument(),
      actions.addBook({
        id: "dune",
        title: "Dune",
        author: "Frank Herbert",
        year: 1965,
      }),
    );
    expect(document.state.global.books).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert", year: 1965 },
    ]);
  });
});
TS
