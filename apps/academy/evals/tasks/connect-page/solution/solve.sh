#!/bin/bash
# Oracle: a route file in hosts/connect/routes/_app/ that lists every reading
# list with useDocumentsOfType, and names itself in the sidebar with
# staticData.nav. `pnpm run tsc` generates the route tree.
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
