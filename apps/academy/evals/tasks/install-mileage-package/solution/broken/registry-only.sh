#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# Switchboard has the dependency, but a fresh Connect worker tries the offline registry.
node -e '
  const config = require("./powerhouse.config.json");
  config.packages.find(p => p.packageName === "@fleet/mileage").provider = "registry";
  require("node:fs").writeFileSync("powerhouse.config.json", JSON.stringify(config, null, 2));
'
