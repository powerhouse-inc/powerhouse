#!/bin/bash
set -euo pipefail
bash /solution/oracle.sh
sed -i 's/status: "PENDING"/status: "MISSING"/' subgraphs/receipts/index.ts
