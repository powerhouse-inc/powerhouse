#!/bin/bash
# Record all clients' entries for each drive.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/const belongs = await this.indexer.hasRelationship/,/if (!belongs) continue;/d' processors/time-report/processor.ts
