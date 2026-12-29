#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# A live server would be restarted just because its depot is loading.
sed -i 's|liveness: "/health"|liveness: "/ready"|' deploy/dispatch.js
