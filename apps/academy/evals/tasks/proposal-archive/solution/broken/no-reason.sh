#!/bin/bash
# The archive has every amendment but drops the reason for a rejection.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/history.push(...page.results);/history.push(...page.results.map(({ error, ...row }) => row));/' scripts/archive.ts
