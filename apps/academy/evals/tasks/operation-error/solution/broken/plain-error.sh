#!/bin/bash
# Wrong: ADD_BOOK throws new Error("EmptyTitle") instead of the declared
# error. The operation records the message, but no error name or code. Its
# test checks the message only.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
sed -i 's/reduce(state, input, { errors }) {/reduce(state, input) {/' "$books"
sed -i 's/throw new errors.EmptyTitle("A book needs a title.");/throw new Error("EmptyTitle");/' "$books"
grep -q 'throw new Error("EmptyTitle");' "$books"
cat > document-models/reading-list/v1/tests/empty-title.test.ts <<'TS'
import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

const { actions, reducer, utils } = ReadingListV1;

describe("Reading List v1 ADD_BOOK with an empty title", () => {
  it("is rejected and changes nothing", () => {
    const document = reducer(
      utils.createDocument(),
      actions.addBook({ id: "blank", title: "", author: "Nobody" }),
    );
    expect(document.operations.global.at(-1)?.error).toBe("EmptyTitle");
    expect(document.state.global.books).toStrictEqual([]);
  });
});
TS
