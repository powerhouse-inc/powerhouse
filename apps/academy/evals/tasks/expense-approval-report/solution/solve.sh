#!/bin/bash
set -eu
cd /app/project
cp /solution/files/*.ts expenses/
sed -i 's/const lines = rows;/const approved = rows.filter((item) => item.status === "APPROVED");\n          const lines = await subgraph.readableByHost(approved, request);/' subgraphs/finance/index.ts
