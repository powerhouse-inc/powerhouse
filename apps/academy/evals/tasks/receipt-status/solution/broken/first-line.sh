#!/bin/bash
set -euo pipefail
bash /solution/oracle.sh
sed -i '/const receipt = doc\.state\.global\.expenses\.find(/,/)?.receipt;/c\          const receipt = doc.state.global.expenses[0]?.receipt;' subgraphs/receipts/index.ts
