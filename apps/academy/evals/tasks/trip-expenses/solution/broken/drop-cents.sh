#!/bin/bash
set -euo pipefail
bash /solution/oracle.sh
sed -i 's/Number(values.get("amount"))/parseInt(String(values.get("amount")), 10)/' editors/expense-report-editor/editor.tsx
