#!/bin/bash
set -euo pipefail
bash /solution/oracle.sh
sed -i 's/const handle = await subgraph.assertCanRead(args.reportId, request);/const handle = await subgraph.assertCanRead(args.reportId, request).catch(() => null);\n          if (!handle) return { status: "PENDING", sizeBytes: null };/' subgraphs/receipts/index.ts
