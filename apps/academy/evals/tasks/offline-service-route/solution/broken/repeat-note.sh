#!/bin/bash
# An offline retry submits the same text twice as separate completions.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i '/WorkOrder.actions.addCompletionNote({ text }),/a\    WorkOrder.actions.addCompletionNote({ text }),' scripts/route.ts
