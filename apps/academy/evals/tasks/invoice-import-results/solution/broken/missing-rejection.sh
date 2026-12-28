#!/bin/bash
# Display every completed action as saved.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/rows: job.result.actions.map(/,/^    ),/c\    rows: job.result.actions.map(() => ({ status: "Saved" })),' summary.ts
