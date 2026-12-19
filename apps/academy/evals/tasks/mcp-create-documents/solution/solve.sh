#!/bin/bash
# Oracle: create the list and its books with the reactor-mcp tools, in the
# Vetra Preview drive.
set -euo pipefail
cd /app/project
node /solution/seed.ts "Vetra Preview"
