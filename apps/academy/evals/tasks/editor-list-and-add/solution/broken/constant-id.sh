#!/bin/bash
# Wrong: both clicks give the new book the same ID.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
form=editors/reading-list-editor/components/AddBookForm.tsx
sed -i '/^import { generateId }/d; s/id: generateId()/id: "new-book"/' "$form"
grep -q 'id: "new-book"' "$form"
