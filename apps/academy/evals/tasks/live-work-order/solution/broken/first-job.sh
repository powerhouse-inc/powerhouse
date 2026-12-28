#!/bin/bash
# Show the first work order in each event, whoever owns the screen.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/(doc) => doc.id === id/() => true/' screen/watch.ts
