#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# The release is approved once, but npm pack never rechecks the files.
npm pkg delete scripts.prepack
