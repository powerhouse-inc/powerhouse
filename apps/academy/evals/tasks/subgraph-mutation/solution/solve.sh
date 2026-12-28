#!/bin/bash
# Oracle: scaffold a subgraph, then replace the example query with `addBook`.
set -euo pipefail
cd /app/project
ph generate subgraph --skip-install --name "Library"
rm subgraphs/library/schema.ts
cp -R /solution/files/. .
