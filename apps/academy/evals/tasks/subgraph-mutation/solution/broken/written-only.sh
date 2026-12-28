#!/bin/bash
# Wrong: the operation log can be ahead of document reads.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
resolver=subgraphs/library/index.ts
sed -i 's/await write.readable;/await write.written;/' "$resolver"
grep -Fq 'await write.written;' "$resolver"
