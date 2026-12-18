#!/bin/bash
# Wrong: createDocument gets no driveId, so the list exists in Vetra but in no
# drive.
set -euo pipefail
cd /app/project
node /solution/seed.ts -
