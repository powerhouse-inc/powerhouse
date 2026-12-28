#!/bin/bash
# Wrong: each replay increments the total again.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
file=processors/book-counts/processor.ts
sed -i 's/if (!inserted) return;/void inserted;/' "$file"
grep -Fq 'void inserted;' "$file"
