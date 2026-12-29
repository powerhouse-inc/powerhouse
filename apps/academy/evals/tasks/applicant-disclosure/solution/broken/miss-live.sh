#!/bin/bash
# Hide live applications from the preview.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/preview: erasurePlan.items,/preview: erasurePlan.items.filter((item) => !item.live),/' report.ts
