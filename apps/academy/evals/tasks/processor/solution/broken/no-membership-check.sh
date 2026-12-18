#!/bin/bash
# Wrong: counts every ADD_BOOK it receives under its own drive, without
# checking that the reading list is in that drive. Every drive's processor
# receives every drive's reading lists, so each row counts all of them.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/if (!inDrive) continue;/void inDrive;/' processors/book-counts/processor.ts
grep -q 'void inDrive;' processors/book-counts/processor.ts
