#!/bin/bash
# Wrong: adds the page in Connect's layout but gives its route no
# staticData.nav, so Connect serves /reading-lists and the sidebar has no
# link to it.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
route=hosts/connect/routes/_app/reading-lists.tsx
sed -i '/staticData: { nav:/d' "$route"
if grep -q 'staticData' "$route"; then exit 1; fi
