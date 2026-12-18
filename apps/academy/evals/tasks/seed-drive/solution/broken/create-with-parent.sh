#!/bin/bash
# Wrong: stores the list with write.create(document, driveId). With a parent,
# create adds only a "child" relationship from the drive. It adds no file
# node, so the drive lists no file named Summer.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/client\.write\.drives\.addFile(driveId, list)/client.write.create(list, driveId)/' scripts/seed.ts
grep -q 'client.write.create(list, driveId)' scripts/seed.ts
