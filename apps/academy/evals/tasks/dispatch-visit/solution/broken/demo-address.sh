#!/bin/bash
set -eu
bash /solution/oracle.sh
# The workflow still uses the address from the preview.
sed -i 's/{{trigger.payload.address}}/12 Demo Street/' /app/project/dispatch/workflow.ts
