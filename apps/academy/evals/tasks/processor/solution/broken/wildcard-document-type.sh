#!/bin/bash
# Wrong: filters on documentType ["*"]. Only documentId honours "*", so the
# reactor delivers no operation to the processor.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's|documentType: \["project/reading-list"\]|documentType: ["*"]|' processors/book-counts/factory.ts
grep -q 'documentType: \["\*"\]' processors/book-counts/factory.ts
