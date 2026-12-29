#!/bin/bash
# Wrong: a drive has no row until its first book is added.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
file=processors/book-counts/processor.ts
sed -i '/if (this._driveId === undefined) return;/,/^      .execute();/d' "$file"
! grep -Fq 'books: 0' "$file"
