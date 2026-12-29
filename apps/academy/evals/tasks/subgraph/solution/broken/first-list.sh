#!/bin/bash
# Wrong: always reads the first result regardless of documentId.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
resolver=subgraphs/library/index.ts
sed -i 's/const handle = await subgraph.assertCanRead/await subgraph.assertCanRead/; /const document = await request.clients.read.get(/,/^          );/c\          const lists = await request.clients.read.find({ type: "project/reading-list" });\n          const document = lists.results[0]!;' "$resolver"
grep -Fq 'const document = lists.results[0]' "$resolver"
