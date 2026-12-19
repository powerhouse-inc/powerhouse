#!/bin/bash
# Oracle: build the list with read.newDocument, add it to the drive with
# write.drives.addFile, then add the books with write.execute.
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
