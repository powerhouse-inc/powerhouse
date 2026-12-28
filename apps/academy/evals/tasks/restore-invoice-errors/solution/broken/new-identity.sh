#!/bin/bash
# Renaming the error preserves DUPLICATE_LINE but changes the importer's stored error ID.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cd document-models/invoice/v1
sed -i 's/LineAlreadyExists/LineAlreadyBilled/g' errors.ts modules/lines.ts
