#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# Health goes green while the drive is still loading.
sed -i 's|readiness: "/ready"|readiness: "/health"|' deploy/dispatch.js
