#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# Shutdown is clean but ordinary sites get no audit workspace.
sed -i 's/slug: "audit"/slug: "audits"/' hosts/switchboard/plugins/review.js
