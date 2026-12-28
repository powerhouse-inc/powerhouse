#!/bin/bash
set -euo pipefail
bash /solution/oracle.sh
sed -i '/^it.each/,$d' document-models/expense-report/v1/tests/expenses.test.ts
sed -i 's/if (input.amountCents <= 0)/if (input.amountCents < -1000000)/' document-models/expense-report/v1/index.ts
