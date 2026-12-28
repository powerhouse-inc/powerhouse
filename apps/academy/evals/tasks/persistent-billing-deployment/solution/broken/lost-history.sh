#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# The report persists, but the reactor used a disposable local store.
sed -i '/^export PH_REACTOR_DATABASE_URL=/d' docker/billing-entrypoint.sh
