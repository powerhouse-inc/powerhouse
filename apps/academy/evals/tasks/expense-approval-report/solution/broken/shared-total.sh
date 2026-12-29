#!/bin/bash
set -eu
bash /solution/oracle.sh
sed -i 's/totalCents = lines.reduce/totalCents = approved.reduce/' /app/project/subgraphs/finance/index.ts
