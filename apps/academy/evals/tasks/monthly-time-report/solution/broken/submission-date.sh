#!/bin/bash
# Use the date of submission for late entries.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/workDay(entry.workDate)/workDay(operation.timestampUtcMs)/' processors/time-report/processor.ts
