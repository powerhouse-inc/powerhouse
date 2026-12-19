#!/bin/bash
# Wrong: the list goes into the project's drive, named after the project,
# instead of the Vetra Preview drive.
set -euo pipefail
cd /app/project
node /solution/seed.ts project
