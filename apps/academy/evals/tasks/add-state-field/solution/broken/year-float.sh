#!/bin/bash
# Wrong: the schema permits fractions even though the tests use whole years.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
dir=document-models/reading-list/v1
sed -i 's/year: ph.Int(/year: ph.Float(/g' "$dir/definition.ts" "$dir/modules/books.ts"
grep -q 'year: ph.Float(' "$dir/definition.ts"
grep -q 'year: ph.Float(' "$dir/modules/books.ts"
