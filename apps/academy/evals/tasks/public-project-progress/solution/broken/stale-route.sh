#!/bin/bash
# Leave the old handler registered during package reload.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/this.route?.dispose();/d' subgraphs/progress/index.ts
