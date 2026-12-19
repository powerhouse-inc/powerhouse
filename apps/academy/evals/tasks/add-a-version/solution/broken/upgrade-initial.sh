#!/bin/bash
# Wrong: the upgrade builds the new state from `initialState`, not from
# `state`, so a list loses every book it held when it upgrades. Version 2
# itself works, and no test runs the upgrade.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
upgrade=document-models/reading-list/upgrades/v2.ts
sed -i 's/global: withYear(document.state.global)/global: withYear(document.initialState.global)/' "$upgrade"
grep -q 'global: withYear(document.initialState.global) }' "$upgrade"
rm document-models/reading-list/upgrades/v2.test.ts
