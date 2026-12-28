#!/bin/bash
set -euo pipefail
cd /app/project
# Only the scaffold was checked in. The Work Order module remains in supply/.
node tools/create-project.mjs depot-dispatch
cp /solution/files/README.md depot-dispatch/
