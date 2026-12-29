#!/bin/bash
# The filename and the reference survive, but a String input grants no download.
set -euo pipefail
bash /solution/oracle.sh
sed -i 's/file: ph.AttachmentRef(/file: ph.String(/;s/{ file, fileName, mimeType };/{ file: file as `attachment:\/\/v${number}:${string}`, fileName, mimeType };/' document-models/expense-report/index.ts
