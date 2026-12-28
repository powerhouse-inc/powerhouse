#!/bin/bash
# Wrong: splice(-1, 1) deletes the last book when the ID is missing.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
sed -i 's/state.books = state.books.filter((book) => book.id !== input.id);/state.books.splice(state.books.findIndex((book) => book.id === input.id), 1);/' "$books"
grep -Fq 'state.books.splice' "$books"
