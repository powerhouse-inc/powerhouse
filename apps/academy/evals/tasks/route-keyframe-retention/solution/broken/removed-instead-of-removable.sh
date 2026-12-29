#!/bin/bash
# Report the number already removed by a preview.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/preview.totals.removableRows/preview.totals.removedRows/' preview.ts
