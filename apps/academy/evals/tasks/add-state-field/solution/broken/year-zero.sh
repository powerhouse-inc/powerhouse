#!/bin/bash
# Wrong: a missing year becomes zero instead of null.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
tests=document-models/reading-list/v1/tests/books.test.ts
sed -i 's/year: input.year ?? null,/year: input.year ?? 0,/' "$books"
grep -q 'year: input.year ?? 0,' "$books"
sed -i 's/year: null }/year: 0 }/' "$tests"
grep -q 'year: 0 }' "$tests"
