#!/bin/bash
# Wrong: every row opens the first document.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
route=hosts/connect/routes/_app/reading-lists.tsx
sed -i 's/id={list.header.id}/id={documents[0]!.header.id}/' "$route"
grep -Fq 'id={documents[0]' "$route"
