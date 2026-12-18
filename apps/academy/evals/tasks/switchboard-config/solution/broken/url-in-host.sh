#!/bin/bash
# Wrong: gives the backend's Postgres storage a url, a local database for
# development, expecting PH_SWITCHBOARD_DATABASE_URL to replace it in
# production. The host file's store wins over that variable, so documents stay
# in the local database, and Switchboard starts without the variable.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
host=hosts/switchboard/host.js
sed -i 's|storage: { kind: "postgres" },|storage: {\n          kind: "postgres",\n          url: "postgres://postgres:postgres@localhost:5432/reading",\n        },|' "$host"
grep -q 'url: "postgres://postgres:postgres@localhost:5432/reading",' "$host"
