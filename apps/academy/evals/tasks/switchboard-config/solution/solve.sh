#!/bin/bash
# Oracle: the switchboard host's runner.port is 4100, and its backend's
# storage is Postgres without a url, so the database comes from
# PH_SWITCHBOARD_DATABASE_URL and Switchboard refuses to start without it.
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
