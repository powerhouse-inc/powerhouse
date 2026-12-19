#!/bin/bash
# Wrong: names the drive app in the default drive's `preferredEditor`, the
# drive header field, where Connect's config takes `app`. The connect host's
# config check refuses the unknown key, and no entry names a drive app.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/"app": "reading-room"/"preferredEditor": "reading-room"/' powerhouse.config.json
grep -q '"preferredEditor": "reading-room"' powerhouse.config.json
