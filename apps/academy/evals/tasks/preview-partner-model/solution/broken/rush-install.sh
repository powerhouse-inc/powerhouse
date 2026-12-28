#!/bin/bash
# Query the model immediately and fail on its first missing response.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/if (response.status === 404) {/a\      if (installed) throw new Error("The model did not load immediately.");' demo.ts
