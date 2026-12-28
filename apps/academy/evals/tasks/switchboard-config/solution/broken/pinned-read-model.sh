#!/bin/bash
# Wrong: only the reactor follows a change of database.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
host=hosts/switchboard/host.js
sed -i 's|storage: { kind: "postgres" },|storage: { kind: "postgres" },\n        readModel: { url: "postgres://reader:secret@db.internal:5432/reading" },|' "$host"
grep -Fq 'readModel: { url:' "$host"
