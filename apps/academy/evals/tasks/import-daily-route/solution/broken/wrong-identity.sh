#!/bin/bash
set -euo pipefail
pnpm exec ph-cli identity new --save /tmp/alternate.env > /dev/null
set -a
source /tmp/alternate.env
set +a
bash /solution/oracle.sh
