#!/bin/bash
# Oracle: scaffold a subgraph, then replace the example query with `books`.
set -euo pipefail
cd /app/project
ph generate subgraph --skip-install --name "Library"
cp -R /solution/files/. .
