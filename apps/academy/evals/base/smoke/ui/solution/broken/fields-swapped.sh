#!/bin/bash
# Wrong: the form adds the book with its title and author swapped.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/addBook({ id: generateId(), title, author })/addBook({ id: generateId(), title: author, author: title })/' editors/reading-list-editor/editor.tsx
grep -q 'title: author' editors/reading-list-editor/editor.tsx
