#!/bin/bash
# The applicant menu hides scoring while retaining the staff route and workflows plugin.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
cp hosts/review/routes/_app/scoring.tsx hosts/apply/routes/_app/
sed -i '/staticData:/d' hosts/apply/routes/_app/scoring.tsx
sed -i 's|plugins: \[\]|plugins: [{ module: "@powerhousedao/connect/plugins/workflows" }]|' hosts/apply/host.js
