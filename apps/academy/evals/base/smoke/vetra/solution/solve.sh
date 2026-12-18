#!/bin/bash
# Oracle: create the list and its books with the reactor-mcp tools, in the
# project's drive. run.ts puts the grader kit in /solution/grader-kit/.
set -euo pipefail
cd /app/project
node /solution/seed.ts project
