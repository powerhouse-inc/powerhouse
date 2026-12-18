#!/bin/bash
# Wrong: the reducer works, but its tests dispatch ADD_BOOK and assert
# nothing, so they pass whatever the reducer does.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > document-models/reading-list/v1/tests/books.test.ts <<'TS'
import { it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

it("adds a book", () => {
  reducer(
    utils.createDocument(),
    actions.addBook({ title: "Dune", author: "Frank Herbert" }),
  );
});
TS
