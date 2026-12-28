#!/bin/bash
set -euo pipefail
cd /app/project
ph generate document-model --name "Expense Report"
rm document-models/expense-report/v1/modules/items.ts document-models/expense-report/v1/tests/items.test.ts document-models/expense-report/v1/tests/document-model.test.ts
ph generate subgraph --name Finance --skip-install
cp -R /solution/files/. .
