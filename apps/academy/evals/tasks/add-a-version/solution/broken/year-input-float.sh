#!/bin/bash
# Wrong: the book uses Int but ADD_BOOK accepts a Float.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v2/modules/books.ts
sed -i 's/year: ph.Int(/year: ph.Float(/' "$books"
grep -q 'year: ph.Float(' "$books"
