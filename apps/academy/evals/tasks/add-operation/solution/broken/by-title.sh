#!/bin/bash
# Wrong: treats the lowercased title as the ID.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
sed -i 's/book.id !== input.id/book.title.toLowerCase() !== input.id/' "$books"
grep -Fq 'book.title.toLowerCase()' "$books"
