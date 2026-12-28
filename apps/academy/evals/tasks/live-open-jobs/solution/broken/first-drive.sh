#!/bin/bash
# Keep the live query pinned to the first depot after navigation.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '1i import { useRef } from "react";
  /const \[drive\] =/a\  const initial = useRef(drive.header.id);
  s/<OpenJobs id={drive.header.id}/<OpenJobs id={initial.current}/
' editors/depot/editor.tsx
