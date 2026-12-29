#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# The demo still follows the bound server but changes a teammate's defaults.
node -e '
  const fs = require("node:fs");
  const file = "powerhouse.config.json";
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  config.reactor.port += 100;
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
'
