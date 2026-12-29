#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# The bucket is configured but the filesystem backend still receives uploads.
sed -i 's/STORAGE: "s3"/STORAGE: "filesystem"/' deploy/receipts.js
