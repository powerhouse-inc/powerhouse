#!/bin/bash
# Wrong: the page mixes in the first file from each drive, whatever its type.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
route=hosts/connect/routes/_app/reading-lists.tsx
sed -i '/^  useDocumentsOfType,/a\  useDrives,' "$route"
sed -i '/^function ReadingLists() {/a\  const drives = useDrives();' "$route"
sed -i '/<ul className=/a\      {drives?.map((drive) => <li key={drive.header.id}>{drive.state.global.nodes[0]?.name}</li>)}' "$route"
grep -Fq 'useDrives()' "$route"
