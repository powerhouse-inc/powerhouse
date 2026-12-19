#!/bin/bash
# Wrong: the list goes into a new drive, Reading, instead of the project's
# drive.
set -euo pipefail
cd /app/project
node /solution/seed.ts Reading
