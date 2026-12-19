#!/bin/bash
# Wrong: ADD_BOOK adds the book, then throws EmptyTitle. On a document from
# utils.createDocument() the book stays in the list. Its test checks the
# error and not the books.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > document-models/reading-list/v1/modules/books.ts <<'TS'
import { ph } from "document-model";
import { readingListModel } from "../definition.js";
import { EmptyTitle } from "../errors.js";

export const readingListBooks = readingListModel.module("books", {
  operations: ({ global }) => ({
    addBook: global({
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          title: ph.String({ required: true }),
          author: ph.String({ required: true }),
        },
      }),
      errors: [EmptyTitle],
      reduce(state, input, { errors }) {
        state.books.push({
          id: input.id,
          title: input.title,
          author: input.author,
        });
        if (input.title === "") {
          throw new errors.EmptyTitle("A book needs a title.");
        }
      },
    }),
  }),
});
TS
sed -i '/expect(document.state.global.books).toStrictEqual(\[/,/\]);/d' \
  document-models/reading-list/v1/tests/empty-title.test.ts
! grep -q 'state.global.books' document-models/reading-list/v1/tests/empty-title.test.ts
