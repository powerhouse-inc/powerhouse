#!/bin/bash
# Deleting the plugin list brings back the default app shell in the applicant portal.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/plugins: \[\],/d' hosts/apply/host.js
