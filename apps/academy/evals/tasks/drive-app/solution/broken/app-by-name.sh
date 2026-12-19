#!/bin/bash
# Wrong: names the drive app in `app` by its display name, Reading Room. Connect
# looks a drive app up by its id, reading-room, so the drive opens in the
# Drive Explorer.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/"app": "reading-room"/"app": "Reading Room"/' powerhouse.config.json
grep -q '"app": "Reading Room"' powerhouse.config.json
