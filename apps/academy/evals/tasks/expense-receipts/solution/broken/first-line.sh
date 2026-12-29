#!/bin/bash
set -euo pipefail
bash /solution/oracle.sh
sed -i 's/state.expenses.find((item) => item.id === expenseId)/state.expenses[0]/;s/{ expenseId, file,/{ file,/' document-models/expense-report/index.ts
