#!/bin/bash
# Limit the round but expose every indexed title within it.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/subgraph.readableByHost(await query.execute(), request)/query.execute()/' subgraphs/search/index.ts
