#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# Both profiles ship, but handoff has no helper registered.
sed -i 's/, { milestones });/);/' cli/index.ts
