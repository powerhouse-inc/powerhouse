#!/bin/bash
# Wrong: returns true as soon as the write is accepted.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
resolver=subgraphs/library/index.ts
sed -i '/^  rejectionGraphQLError,/d; s/const write = await request.clients.write.execute/await request.clients.write.execute/; /const { job } = await write.readable;/,/if (rejected) throw/d' "$resolver"
! grep -q 'readable' "$resolver"
