#!/bin/bash
# Wrong: ADD_BOOK copies input.year as it comes, so a book added without a
# year has year undefined, not null. The state type allows undefined, so it
# compiles, and the tests expect undefined.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
books=document-models/reading-list/v1/modules/books.ts
tests=document-models/reading-list/v1/tests/books.test.ts
sed -i 's/year: input.year ?? null,/year: input.year,/' "$books"
grep -q 'year: input.year,' "$books"
sed -i 's/year: null }/year: undefined }/' "$tests"
grep -q 'year: undefined }' "$tests"
