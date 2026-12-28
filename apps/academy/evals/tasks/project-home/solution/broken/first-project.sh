#!/bin/bash
# The dialog remembers the right project, but the save service uses the first drive.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/void create(project.header.id)/void create(drives![0]!.header.id)/' hosts/connect/routes/_app/index.tsx
