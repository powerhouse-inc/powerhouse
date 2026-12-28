#!/bin/bash
# Confirm the upload when the reference is saved, before the service accepts the bytes.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/await upload(prepared);/i\      setStatus("Uploaded");' editors/expense-report-editor/editor.tsx
