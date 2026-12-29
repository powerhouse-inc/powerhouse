#!/bin/bash
# The replacement gets the corrected clause, but the voided invoice still claims the contract.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i '/const { added } = await client.write.moveRelationship(/,/await added.readable;/c\      const page = await client.read.getOutgoingRelationshipEdges(invoiceId, citation);\n      const edge = page.results.find((edge) => edge.targetId === contractId);\n      if (!edge?.metadata) throw new Error("Missing clause");\n      const link = await client.write.addRelationship(replacementId, contractId, citation, edge.metadata);\n      await link.readable;' scripts/billing.ts
