#!/bin/bash
# Load private details before checking read permission.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/const handle = await subgraph.assertCanRead/d; s/handle.fetchIdentifier/args.idOrSlug/; /if (!Proposal.utils.isDocumentOfType/i\          await subgraph.assertCanRead(document.header.id, request);' subgraphs/proposals/index.ts
