#!/bin/bash
# Both controls update a shared field, so section changes appear in team history.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cd document-models/proposal/v1
sed -i '/title: ph.String/i\          lastSection: ph.String(),
/title: "Grant proposal"/i\        lastSection: null,' definition.ts
sed -i 's/Section: local(/Section: global(/g' modules/review.ts
