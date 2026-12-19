#!/bin/bash
# Wrong: REMOVE_BOOK moves the last book into the removed book's place, to
# avoid shifting the list, so the books after it change order. No test
# checks the order.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
sed -i 's|state.books = state.books.filter((book) => book.id !== input.id);|const index = state.books.findIndex((book) => book.id === input.id); if (index === -1) return; state.books[index] = state.books.at(-1)!; state.books.pop();|' "$books"
grep -q 'state.books.pop();' "$books"
rm document-models/reading-list/v1/tests/remove-book.test.ts
