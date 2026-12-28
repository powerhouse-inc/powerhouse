#!/bin/bash
# The cleanup treats a reference as ownership and also removes the independent policy.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i '/const deletion =/i\  const cited = await client.read.getOutgoingRelationships(roundId, "cites");\n  for (const policy of cited.results) {\n    const removed = await client.write.deleteDocument(policy.header.id);\n    await removed.readable;\n  }' scripts/rounds.ts
