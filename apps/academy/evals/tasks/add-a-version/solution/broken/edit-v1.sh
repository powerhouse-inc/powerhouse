#!/bin/bash
# Wrong: makes year required in version 1 itself, as a change to a model no
# document uses yet. No version 2 exists, so lists made with version 1 can't
# upgrade, and the project's tests only cover the edited version.
set -euo pipefail
cd /app/project
dir=document-models/reading-list/v1
sed -i 's/author: ph.String({ required: true }),/&\n    year: ph.Int({ required: true }),/' "$dir/definition.ts"
sed -i 's/author: ph.String({ required: true }),/&\n          year: ph.Int({ required: true }),/' "$dir/modules/books.ts"
sed -i 's/author: input.author,/&\n          year: input.year,/' "$dir/modules/books.ts"
grep -q 'year: ph.Int' "$dir/definition.ts"
grep -q 'year: input.year,' "$dir/modules/books.ts"
cat > "$dir/tests/books.test.ts" <<'TS'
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
