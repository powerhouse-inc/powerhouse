#!/bin/bash
# The list is filtered, but opening a row selects the first matching title across the drive.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '1i import { useNodesInSelectedDrive } from "@powerhousedao/reactor-browser";
  /const nodes =/a\  const all = useNodesInSelectedDrive() ?? [];
  s/=> open(node)/=> open(all.find((other) => other.name === node.name))/
' editors/project-updates/editor.tsx
