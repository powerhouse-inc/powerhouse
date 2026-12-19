#!/bin/bash
# Wrong: builds the list with read.newDocument but without a name. addFile
# names the file node after the document, so with no name the node takes the
# document's id, and the drive lists no file named Summer.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i '/name: "Summer",/d' scripts/seed.ts
! grep -q 'Summer"' scripts/seed.ts
