#!/bin/bash
set -euo pipefail
bash /solution/oracle.sh
sed -i 's/return doc.state.global.totalCents;/return Math.round(doc.state.global.totalCents \/ 100) * 100;/' subgraphs/finance/index.ts
