#!/bin/bash
# The importer validates only the first line, although the returns app checks every code.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/input.lines.some/input.lines.slice(0, 1).some/' document-models/work-order/v1/modules/supplies.ts
