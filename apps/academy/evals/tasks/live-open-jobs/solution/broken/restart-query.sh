#!/bin/bash
# Recreating the callback on each render restarts the subscription when
# the database sends a result, even if no work order changed.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '
  s/createProcessorQuery,/useRelationalQuery,/
  /const useWorkOrders = createProcessorQuery/d
  s/useWorkOrders(id, /useRelationalQuery(WorkOrderIndex, id, /
' editors/depot/editor.tsx
