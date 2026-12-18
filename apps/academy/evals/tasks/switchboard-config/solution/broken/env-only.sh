#!/bin/bash
# Wrong: sets the port and leaves the stores to the environment, with no
# storage block. PH_SWITCHBOARD_DATABASE_URL moves both stores when it is
# set, but without it Switchboard starts on the PGlite folders in .ph/
# instead of refusing.
set -euo pipefail
cd /app/project
host=hosts/switchboard/host.js
sed -i 's|port: config.reactor?.port ?? 4001,|port: 4100,|' "$host"
grep -q 'port: 4100,' "$host"
