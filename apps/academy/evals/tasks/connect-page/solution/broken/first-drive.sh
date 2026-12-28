#!/bin/bash
# Wrong: lists only the first result.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
route=hosts/connect/routes/_app/reading-lists.tsx
sed -i 's/documents.map(/documents.slice(0, 1).map(/' "$route"
grep -Fq 'slice(0, 1)' "$route"
