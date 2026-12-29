#!/bin/bash
# Include unpublished project milestones in the counters.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/ \&\& row.published//' subgraphs/progress/index.ts
