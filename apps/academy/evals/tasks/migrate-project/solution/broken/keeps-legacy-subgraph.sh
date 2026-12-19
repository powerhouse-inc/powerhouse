#!/bin/bash
# Wrong: converts the document model only. The library subgraph still extends
# BaseSubgraph, and it compiles and serves the query, so only the legacy check
# catches it.
set -euo pipefail
cd /app/project
ph migrate --document-models
grep -q 'extends BaseSubgraph' subgraphs/library/index.ts
