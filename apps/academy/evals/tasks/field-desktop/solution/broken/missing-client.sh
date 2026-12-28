#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# Only the project was built, leaving no Connect client to serve.
npm pkg set 'scripts.field:build=ph-cli build'
