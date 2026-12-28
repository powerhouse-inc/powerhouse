#!/bin/bash
# Remove deleted sheets but leave purged ones in the dashboard.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/const deleted = deletedDocumentId/i\      if (operation.action.type === "PURGE_DOCUMENT") continue;' processors/billing/processor.ts
