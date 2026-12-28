#!/bin/bash
# Only the sidebar node is renamed. Opening the file still shows the template title.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i '1iimport { updateNode } from "@powerhousedao/shared/document-drive";
s/client.write.drives.renameNode(driveId, brief, name)/client.write.execute(driveId, "main", [updateNode({ id: brief, name })])/' scripts/template.ts
