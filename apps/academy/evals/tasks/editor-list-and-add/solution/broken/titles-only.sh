#!/bin/bash
# Wrong: each list item shows the book's title but not its author.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
file=editors/reading-list-editor/components/BookList.tsx
sed -i 's/{book.title} by {book.author}/{book.title}/' "$file"
if grep -q 'book.author' "$file"; then exit 1; fi
