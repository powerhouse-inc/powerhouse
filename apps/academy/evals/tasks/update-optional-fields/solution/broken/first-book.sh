#!/bin/bash
# Wrong: the form always edits the first book.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
sed -i 's/state.books.find((book) => book.id === input.id)/state.books[0]/' "$books"
grep -Fq 'const book = state.books[0]' "$books"
