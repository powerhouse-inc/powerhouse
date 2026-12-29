#!/bin/bash
# Require an affirmative verdict on partner sites that have no preflight check.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/status === "unsupported" || allAllowed === true/status === "ready" \&\& allAllowed === true/' editors/proposal-editor/editor.tsx
