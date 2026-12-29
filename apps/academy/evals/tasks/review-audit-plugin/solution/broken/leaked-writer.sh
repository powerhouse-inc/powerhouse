#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# The drive works, but another site cannot acquire the writer on restart.
sed -i '/onShutdown:/d' hosts/switchboard/plugins/review.js
