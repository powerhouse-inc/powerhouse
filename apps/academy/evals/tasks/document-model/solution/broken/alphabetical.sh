#!/bin/bash
# Wrong: the reducer sorts titles instead of appending in submission order.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
sed -i '/state.books.push(/a\        state.books.sort((a, b) => a.title.localeCompare(b.title));' "$books"
grep -Fq 'state.books.sort' "$books"
