#!/bin/bash
# Wrong: converts the subgraph only. The reading-list model keeps its
# reading-list.json spec and its gen/ folder, and it still compiles and
# dispatches, so only the legacy check catches it.
set -euo pipefail
cd /app/project
ph migrate --subgraphs
test -d document-models/reading-list/v1/gen
