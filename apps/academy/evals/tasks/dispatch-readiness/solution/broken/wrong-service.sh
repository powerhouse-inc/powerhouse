#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# The collector groups dispatch writes with unrelated Switchboards.
sed -i 's/dispatch-api/switchboard/' deploy/dispatch.js
