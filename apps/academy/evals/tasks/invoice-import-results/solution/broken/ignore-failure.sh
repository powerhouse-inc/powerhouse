#!/bin/bash
# Report a failed job as still pending when it has no result.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/if (job.status === "FAILED") {/,/^  }/d' summary.ts
