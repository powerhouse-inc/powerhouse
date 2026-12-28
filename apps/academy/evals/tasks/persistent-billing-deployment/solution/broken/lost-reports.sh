#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# History survives, but the report was stored inside the old instance.
sed -i '/^export DATABASE_URL=/d' docker/billing-entrypoint.sh
