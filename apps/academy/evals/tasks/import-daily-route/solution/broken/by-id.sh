#!/bin/bash
set -euo pipefail
node -p 'JSON.stringify(require("./stops.json").sort((a,b)=>a.input.id.localeCompare(b.input.id)))' > /tmp/sorted.json
STOPS=/tmp/sorted.json bash /solution/oracle.sh
