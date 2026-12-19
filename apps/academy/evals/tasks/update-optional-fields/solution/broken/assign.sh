#!/bin/bash
# Wrong: UPDATE_BOOK copies the input onto the book with Object.assign. A
# field left out keeps its value, but one sent as null overwrites it with
# null. It compiles, and the only test leaves fields out.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
sed -i '/if (input.title != null) book.title = input.title;/d' "$books"
sed -i 's/if (input.author != null) book.author = input.author;/Object.assign(book, input);/' "$books"
grep -q 'Object.assign(book, input);' "$books"
cat > document-models/reading-list/v1/tests/update-book.test.ts <<'TS'
import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 UPDATE_BOOK", () => {
  it("changes only the fields it is given", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addBook({ id: "dune", title: "Dnue", author: "Frank Herbert" }),
    );
    document = reducer(
      document,
      actions.updateBook({ id: "dune", title: "Dune" }),
    );
    expect(document.state.global.books).toStrictEqual([
      { id: "dune", title: "Dune", author: "Frank Herbert" },
    ]);
  });
});
TS
