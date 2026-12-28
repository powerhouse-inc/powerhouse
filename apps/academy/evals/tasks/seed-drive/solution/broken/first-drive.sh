#!/bin/bash
# Wrong: seeds the first drive in search order instead of the requested one.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
seed=scripts/seed.ts
sed -i '/  const list = await client.read.newDocument/i\  const drives = await client.read.find({ type: "powerhouse/document-drive" });\n  driveId = drives.results[0]!.header.id;' "$seed"
grep -Fq 'driveId = drives.results[0]' "$seed"
