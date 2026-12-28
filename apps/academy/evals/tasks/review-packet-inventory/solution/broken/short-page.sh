#!/bin/bash
# A short page is mistaken for the last page.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/cursor = page.nextCursor;/cursor = page.results.length < 20 ? undefined : page.nextCursor;/' scripts/packet.ts
