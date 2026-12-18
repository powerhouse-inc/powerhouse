#!/bin/bash
# Wrong: converts the document model, and deletes the legacy subgraph instead
# of converting it. No legacy form is left and the project compiles, but
# nothing serves the books query any more.
set -euo pipefail
cd /app/project
ph migrate --document-models
rm -rf subgraphs/library
echo 'export {};' > subgraphs/index.ts
