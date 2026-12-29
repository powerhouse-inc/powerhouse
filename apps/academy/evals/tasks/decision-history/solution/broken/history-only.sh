#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/<p>Score {document.state.global.score}<\/p>/d' editors/proposal-editor/editor.tsx
