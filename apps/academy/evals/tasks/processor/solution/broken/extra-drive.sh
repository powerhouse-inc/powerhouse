#!/bin/bash
# Wrong: a copied zero row puts the empty drive in several namespaces.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
file=processors/book-counts/processor.ts
sed -i 's/{ drive_id: this._driveId, books: 0 }/[&, { drive_id: "drive-3", books: 0 }]/' "$file"
grep -Fq 'drive_id: "drive-3"' "$file"
