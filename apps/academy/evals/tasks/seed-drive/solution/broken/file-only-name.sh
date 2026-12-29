#!/bin/bash
# Wrong: the drive entry says Summer, but the stored document has another name.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
seed=scripts/seed.ts
sed -i '/  await books.readable;/a\  const renamed = await client.write.rename(added.documentId, "Untitled");\n  await renamed.readable;' "$seed"
grep -Fq 'client.write.rename' "$seed"
