#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# A copied workspace URL still points to another site's Switchboard.
sed -i 's|{ $env: "PROJECTS_DRIVE_URL" }|"http://localhost:7478/d/powerhouse"|' hosts/assistant/host.js
