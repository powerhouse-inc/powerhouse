#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
# Delegation works, but each role gets the other role's instructions.
node -e '
  const profiles = require("./agents/profiles.json");
  const [main, helper] = profiles;
  [main.sections, helper.sections] = [helper.sections, main.sections];
  require("node:fs").writeFileSync("agents/profiles.json", JSON.stringify(profiles));
'
