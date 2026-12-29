#!/bin/bash
# Clear the draft on every success callback, even on rejection.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/if (rejected.length) return;/d; s/(_saved, { rejected })/()/' editors/expense-report-editor/editor.tsx
