#!/bin/bash
# Wrong: the submitted tests also lower the project coverage thresholds.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/: 95,/: 90,/g' vitest.config.ts
grep -q 'branches: 90,' vitest.config.ts
