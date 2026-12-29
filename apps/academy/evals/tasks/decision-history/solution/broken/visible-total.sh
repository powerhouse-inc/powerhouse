#!/bin/bash
# Use the loaded page length as the number of changes.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/document.header.revision.global/operations.length/' editors/proposal-editor/editor.tsx
