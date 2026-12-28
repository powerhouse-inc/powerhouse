#!/bin/bash
# Ignore a corrected entry once its key exists.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/doUpdateSet({ minutes: entry.minutes })/doNothing()/' processors/billing/processor.ts
